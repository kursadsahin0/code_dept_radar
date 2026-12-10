import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { zonedDay, zonedDayStart } from '@/lib/zoned-time';
import { startAnalysis } from '@/modules/analysis/service';
import { resolveRange } from '@/modules/analytics/schemas';
import { getAnalyticsOverview, getComplexityTrend, getFileHistory, getHealthTrend, getHistoricalInsights, getHotspotHistory, getIssueLifecycleTrend, getIssueTrend, getLanguageHistory, getProjectAnalytics, getRemediationProgress } from '@/modules/analytics/service';
import { ensureTrendSnapshots, writeTrendSnapshot } from '@/modules/analytics/snapshot';
import { historicalInsights, rangeInsights } from '@/modules/analytics/trends';
import { loadAnalyticsWindow, type TrendPoint } from '@/modules/analytics/window';
import { getDebtScore, updateRuleConfiguration } from '@/modules/debt/service';
import { updateIssueStatus } from '@/modules/issues/service';
import { createProject } from '@/modules/projects/service';
import { analysisConfig } from '@/server/analysis/config';
import { clearAnalysisResults } from '@/server/analysis/persistence';
import { processNextJob } from '@/server/analysis/worker';
import type { TenantContext } from '@/server/authz/context';
import { admin as db } from './admin-db';
import { setGitHubSourceForTests } from '@/server/github/source';
import { FakeGitHubSource, repositoryArchive, type ArchiveEntry } from './analysis-fixtures';
import { addMember, signUp } from './helpers';

/*
 * Historical analytics (P10). Every history here is made of analyses the real worker and engine
 * produced; a test only moves their completion time into the past, then rebuilds the snapshots the
 * same way the application does.
 */

const lines = (count: number, line: (index: number) => string) => Array.from({ length: count }, (_, index) => line(index)).join('\n');
const complex = (name: string, complexity: number) => `export function ${name}(value: number) {\n  let total = value;\n${lines(complexity - 1, () => '  if (total > value) { total += value; }')}\n  return total;\n}\n`;
const FILLER = `${lines(120, (i) => `export const value${i} = '${i}';`)}\n`;
const WIDE = 'export function build(a: string, b: string, c: string, d: string, e: string, f: string, g: string) {\n  return [a, b, c, d, e, f, g];\n}\n';
const VIEW = `// TODO: remove the banner\nexport default 'banner';\n`;

/** A complex function and a TODO in app.ts, a long parameter list in util.ts, a TODO in a JavaScript file. */
const BASE: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${complex('route', 18)}${FILLER}` },
  { path: 'src/util.ts', content: WIDE },
  { path: 'web/view.js', content: VIEW },
];
/** The complex function is gone. */
const SIMPLER: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${FILLER}` },
  { path: 'src/util.ts', content: WIDE },
  { path: 'web/view.js', content: VIEW },
];
/** util.ts is deleted and a new file brings a TODO. */
const MOVED: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${complex('route', 18)}${FILLER}` },
  { path: 'web/view.js', content: VIEW },
  { path: 'src/extra.ts', content: '// TODO: write this\nexport const extra = true;\n' },
];
/** util.ts still exists but no longer parses. */
const BROKEN: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${complex('route', 18)}${FILLER}` },
  { path: 'src/util.ts', content: 'export function ( {\n' },
  { path: 'web/view.js', content: VIEW },
];

const DAY = 86_400_000;
const NOW = new Date();
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

let source: FakeGitHubSource;
beforeEach(() => {
  source = new FakeGitHubSource();
  setGitHubSourceForTests(source);
});

async function setup(email = 'ada@example.com', name = 'Ada') {
  const account = await signUp(name, email);
  const project = await createProject(account.tenant, { name: 'Alpha', repositoryUrl: `https://github.com/acme/${name.toLowerCase()}` });
  return { ...account, project };
}

/** Runs a real analysis and, when `finishedAt` is given, places it at that moment of the past. */
async function analyze(tenant: TenantContext, projectId: string, entries: ArchiveEntry[], finishedAt?: Date): Promise<string> {
  source.archive = repositoryArchive(entries);
  const { id } = await startAnalysis(tenant, projectId);
  expect(await processNextJob('test-worker', { ...analysisConfig(), heartbeatMs: 25 })).toEqual({ analysisId: id, outcome: 'COMPLETED' });
  if (finishedAt) {
    await db.analysis.update({ where: { id }, data: { finishedAt, debtEvaluatedAt: finishedAt } });
    await writeTrendSnapshot(db, id);
  }
  return id;
}

const fingerprints = async (analysisId: string, where: object = {}) => new Set((await db.analysisIssue.findMany({ where: { analysisId, ...where }, select: { fingerprint: true } })).map((row) => row.fingerprint));
const issueOf = (analysisId: string, ruleId: string) => db.analysisIssue.findFirstOrThrow({ where: { analysisId, ruleId }, orderBy: { filePath: 'asc' } });
const ALL = { range: 'all' } as const;

describe('code health trend', () => {
  it('follows the score up and down, one point per analysis', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, BASE, daysAgo(20));
    const second = await analyze(tenant, project.id, SIMPLER, daysAgo(10));
    const third = await analyze(tenant, project.id, BASE, daysAgo(1));

    const health = await getHealthTrend(tenant, project.id, ALL, NOW);
    expect(health.points.map((point) => point.analysisId)).toEqual([first, second, third]);
    const [a, b, c] = health.points.map((point) => point.score as number) as [number, number, number];
    expect(b).toBeGreaterThan(a);
    expect(c).toBe(a);
    // Each point carries what the chart shows and links to: score, analysis, date and issue count.
    const recorded = await getDebtScore(tenant, second);
    expect(health.points[1]).toMatchObject({ number: 2, score: recorded.current?.score, issueCount: recorded.current?.totalIssues, date: daysAgo(10).toISOString(), methodologyVersion: recorded.recorded?.methodologyVersion });
    expect(health.trend).toMatchObject({ from: a, to: c, delta: 0, direction: 'flat', points: 3 });

    const rising = await getHealthTrend(tenant, project.id, { range: 'custom', from: daysAgo(25).toISOString().slice(0, 10), to: daysAgo(5).toISOString().slice(0, 10) }, NOW);
    expect(rising.trend).toMatchObject({ from: a, to: b, delta: b - a, direction: 'up', points: 2, fromAnalysis: 1, toAnalysis: 2 });
    const falling = await getHealthTrend(tenant, project.id, { range: '30d' }, NOW);
    expect(falling.points).toHaveLength(3);
    expect((await getHealthTrend(tenant, project.id, { range: 'custom', from: daysAgo(12).toISOString().slice(0, 10), to: daysAgo(0).toISOString().slice(0, 10) }, NOW)).trend).toMatchObject({ direction: 'down', delta: c - b });
  });

  it('states no trend from a single analysis or from none', async () => {
    const { tenant, project } = await setup();
    const empty = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    expect(empty).toMatchObject({ analyses: 0, overview: null, totalAnalyses: 0, lastAnalysis: null });
    expect(empty.health).toMatchObject({ points: [], trend: null, noTrendReason: 'NO_SCORE' });
    expect(empty.insights.insights).toEqual([]);

    await analyze(tenant, project.id, BASE, daysAgo(2));
    const one = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    expect(one.health.points).toHaveLength(1);
    expect(one.health).toMatchObject({ trend: null, noTrendReason: 'INSUFFICIENT_POINTS' });
    expect(one.issues.change).toBeNull();
    expect(one.remediation.change).toBeNull();
    expect(one.overview).toMatchObject({ comparedWith: null, scoreDelta: null, unresolvedDelta: null });
    expect(one.insights).toEqual({ head: null, base: null, insights: [], range: null });
  });

  it('does not compare scores of different methodology versions', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, BASE, daysAgo(20));
    await analyze(tenant, project.id, SIMPLER, daysAgo(10));
    await db.debtScore.update({ where: { analysisId: first }, data: { methodologyVersion: 1 } });
    await writeTrendSnapshot(db, first);

    const analytics = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    expect(analytics.health.methodologyVersions).toHaveLength(2);
    expect(analytics.health.methodologyChanges).toEqual([expect.objectContaining({ number: 2, from: 1 })]);
    expect(analytics.health).toMatchObject({ trend: null, noTrendReason: 'METHODOLOGY_CHANGED' });
    expect(analytics.overview?.scoreDelta).toBeNull();
    const types = analytics.insights.insights.map((insight) => insight.type);
    expect(types).toContain('METHODOLOGY_CHANGED');
    expect(types.some((type) => type.startsWith('SCORE_'))).toBe(false);

    // A third analysis with the current methodology: the trend covers the two comparable scores only.
    await analyze(tenant, project.id, BASE, daysAgo(1));
    expect((await getHealthTrend(tenant, project.id, ALL, NOW)).trend).toMatchObject({ points: 2, fromAnalysis: 2, toAnalysis: 3, direction: 'down' });
  });
});

describe('technical debt trend', () => {
  it('counts issues per analysis from the stored rows, by status group and severity', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, SIMPLER, daysAgo(20));
    const second = await analyze(tenant, project.id, BASE, daysAgo(10));
    const trend = await getIssueTrend(tenant, project.id, ALL, NOW);
    for (const [index, analysisId] of [first, second].entries()) {
      const rows = await db.analysisIssue.groupBy({ by: ['severity'], where: { analysisId }, _count: { _all: true } });
      const of = (severity: string) => rows.find((row) => row.severity === severity)?._count._all ?? 0;
      const total = rows.reduce((sum, row) => sum + row._count._all, 0);
      expect(trend.points[index]).toMatchObject({ detected: total, open: total, unresolved: total, acknowledged: 0, resolved: 0, ignored: 0, critical: of('CRITICAL'), high: of('HIGH'), medium: of('MEDIUM'), low: of('LOW'), info: of('INFO') });
    }
    const [before, after] = trend.points as [(typeof trend.points)[number], (typeof trend.points)[number]];
    expect(after.detected).toBe(before.detected + 1);
    expect(after.high + after.critical).toBe(before.high + before.critical + 1);
    expect(trend.change).toEqual({ from: before.unresolved, to: after.unresolved, delta: 1, comparable: true });
    expect(trend.ruleChanges).toEqual([]);

    // Fewer issues, and a severity that changes: the same function grows far more complex.
    await analyze(tenant, project.id, SIMPLER, daysAgo(5));
    await analyze(tenant, project.id, [{ path: 'src/app.ts', content: `// TODO: split this module\n${complex('route', 40)}${FILLER}` }, ...BASE.slice(1)], daysAgo(1));
    const later = (await getIssueTrend(tenant, project.id, ALL, NOW)).points;
    expect(later[2]?.detected).toBe(before.detected);
    expect(later[3]).toMatchObject({ detected: after.detected, critical: after.critical + 1, high: after.high - 1 });
  });

  it('keeps open, acknowledged, resolved and ignored issues apart when statuses change', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(10));
    const latest = await analyze(tenant, project.id, BASE, daysAgo(1));
    const before = (await getIssueTrend(tenant, project.id, ALL, NOW)).points[1];
    const scoreBefore = (await getHealthTrend(tenant, project.id, ALL, NOW)).points[1]?.score as number;

    await updateIssueStatus(tenant, (await issueOf(latest, 'complexity/high-cyclomatic')).id, { status: 'RESOLVED' });
    await updateIssueStatus(tenant, (await issueOf(latest, 'complexity/excessive-parameters')).id, { status: 'WONT_FIX' });
    await updateIssueStatus(tenant, (await issueOf(latest, 'maintainability/todo-marker')).id, { status: 'ACKNOWLEDGED' });

    const points = (await getIssueTrend(tenant, project.id, ALL, NOW)).points;
    const after = points[1];
    // The same issues are still detected; only their status groups moved.
    expect(after).toMatchObject({ detected: before?.detected, resolved: 1, ignored: 1, acknowledged: 1, open: (before?.open ?? 0) - 3, unresolved: (before?.unresolved ?? 0) - 2 });
    // The earlier analysis is history and is not rewritten.
    expect(points[0]).toMatchObject({ resolved: 0, ignored: 0, acknowledged: 0 });
    // The snapshot follows the change: its score and effort equal P08's current values.
    const current = (await getDebtScore(tenant, latest)).current;
    const health = (await getHealthTrend(tenant, project.id, ALL, NOW)).points[1];
    expect(health).toMatchObject({ score: current?.score, issueCount: current?.totalIssues });
    expect(health?.score).toBeGreaterThan(scoreBefore);
    expect((await getRemediationProgress(tenant, project.id, ALL, NOW)).latest).toMatchObject({ remainingEffort: current?.estimatedEffortMinutes, openIssues: after?.unresolved, markedResolved: 1, ignored: 1 });
  });

  it('marks analyses that ran with different rule settings', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(10));
    await updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/high-cyclomatic', enabled: true, thresholds: { threshold: 30, critical: 60 } });
    const second = await analyze(tenant, project.id, BASE, daysAgo(1));
    const analytics = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    expect(analytics.issues.ruleChanges).toEqual([{ analysisId: second, number: 2 }]);
    expect(analytics.issues.change).toMatchObject({ delta: -1, comparable: false });
    // Fewer issues were found, but because the rule changed, not the code: no improvement is claimed.
    const types = analytics.insights.insights.map((insight) => insight.type);
    expect(types).toContain('RULES_CHANGED');
    expect(types).not.toContain('ISSUES_DECREASED');
    expect(types).not.toContain('ISSUES_DISAPPEARED');
    expect(analytics.overview?.unresolvedDelta).toBeNull();
    expect(analytics.lifecycle.points[1]).toMatchObject({ excludedRules: 1, disappeared: 0, new: 0 });
    expect(analytics.lifecycle.analysesWithExcludedRules).toBe(1);
  });
});

describe('issue lifecycle', () => {
  it('separates new, persistent, disappeared and reappeared issues by fingerprint', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, BASE, daysAgo(30));
    const second = await analyze(tenant, project.id, MOVED, daysAgo(20));
    const third = await analyze(tenant, project.id, BASE, daysAgo(10));
    const [a, b, c] = await Promise.all([fingerprints(first), fingerprints(second), fingerprints(third)]);
    const lifecycle = await getIssueLifecycleTrend(tenant, project.id, ALL, NOW);

    // The first analysis of the branch is a baseline: nothing is "new" against nothing.
    expect(lifecycle.points[0]).toMatchObject({ baseline: true, new: null, persistent: null, disappeared: null, reappeared: null });
    // util.ts was deleted (its issue is verifiably gone) and extra.ts brought one issue.
    expect(lifecycle.points[1]).toMatchObject({
      baseline: false,
      new: [...b].filter((fp) => !a.has(fp)).length,
      persistent: [...b].filter((fp) => a.has(fp)).length,
      disappeared: [...a].filter((fp) => !b.has(fp)).length,
      reappeared: 0,
      unverifiedGone: 0,
    });
    expect(lifecycle.points[1]).toMatchObject({ new: 1, disappeared: 1 });
    // util.ts is back: its issue was seen before, so it reappeared and is not new.
    expect(lifecycle.points[2]).toMatchObject({ new: 0, reappeared: [...c].filter((fp) => !b.has(fp) && a.has(fp)).length, disappeared: [...b].filter((fp) => !c.has(fp)).length });
    expect(lifecycle.points[2]).toMatchObject({ reappeared: 1, disappeared: 1 });
    expect(lifecycle.totals).toMatchObject({ new: 1, reappeared: 1, disappeared: 2, unverifiedGone: 0, persistent: [...c].filter((fp) => b.has(fp)).length });
    expect(lifecycle.comparedAnalyses).toBe(2);
  });

  it('does not call an issue resolved when its file was not analyzed again', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(10));
    const second = await analyze(tenant, project.id, BROKEN, daysAgo(1));
    expect(await db.analysisFile.findFirst({ where: { analysisId: second, filePath: 'src/util.ts' }, select: { parserStatus: true } })).toEqual({ parserStatus: 'FAILED' });
    const analytics = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    expect(analytics.lifecycle.points[1]).toMatchObject({ disappeared: 0, unverifiedGone: 1 });
    expect(analytics.remediation.window).toMatchObject({ resolvedInCode: 0, removedEffort: 0 });
    expect(analytics.insights.insights.map((insight) => insight.type)).not.toContain('ISSUES_DISAPPEARED');
  });

  it('keeps manual status changes apart from what the code shows', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(10));
    const second = await analyze(tenant, project.id, BASE, daysAgo(5));
    const complexIssue = await issueOf(second, 'complexity/high-cyclomatic');
    const wide = await issueOf(second, 'complexity/excessive-parameters');
    await updateIssueStatus(tenant, complexIssue.id, { status: 'RESOLVED' });
    await updateIssueStatus(tenant, wide.id, { status: 'FALSE_POSITIVE' });

    let lifecycle = await getIssueLifecycleTrend(tenant, project.id, ALL, NOW);
    // Marked resolved by a user: the code still has the issue, so nothing disappeared.
    expect(lifecycle.points[1]).toMatchObject({ manuallyResolved: 1, manuallyIgnored: 1, manuallyReopened: 0, disappeared: 0, persistent: (await fingerprints(second)).size });
    expect(lifecycle.manual).toEqual({ resolved: 1, ignored: 1, reopened: 0 });

    await updateIssueStatus(tenant, complexIssue.id, { status: 'OPEN' });
    lifecycle = await getIssueLifecycleTrend(tenant, project.id, ALL, NOW);
    expect(lifecycle.points[1]).toMatchObject({ manuallyResolved: 1, manuallyReopened: 1 });

    // The next analysis no longer finds the complex function: now it is gone from the code.
    await updateIssueStatus(tenant, complexIssue.id, { status: 'RESOLVED' });
    await analyze(tenant, project.id, SIMPLER, daysAgo(1));
    const analytics = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    expect(analytics.lifecycle.points[2]).toMatchObject({ disappeared: 1, manuallyResolved: 0 });
    expect(analytics.remediation.window).toMatchObject({ resolvedInCode: 1, markedResolved: 1 });
    expect(analytics.remediation.window?.removedEffort).toBe(complexIssue.effortMinutes);
    // The ignored issue is carried, still detected and still ignored.
    expect(analytics.issues.points[2]).toMatchObject({ ignored: 1, resolved: 0 });
  });
});

describe('complexity and language history', () => {
  it('reports what the parsers measured, and null where nothing was measured', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, SIMPLER, daysAgo(10));
    const big = `${lines(520, (i) => `export const row${i} = ${i};`)}\n`;
    const second = await analyze(tenant, project.id, [...BASE, { path: 'src/big.ts', content: big }], daysAgo(1));
    const trend = await getComplexityTrend(tenant, project.id, ALL, NOW);
    for (const [index, analysisId] of [first, second].entries()) {
      const summary = await db.analysisSummary.findUniqueOrThrow({ where: { analysisId } });
      expect(trend.points[index]).toMatchObject({ averageComplexity: summary.averageComplexity, maximumComplexity: summary.maxComplexity, functionCount: summary.functionCount, functionsMeasured: summary.functionCount });
    }
    expect(trend.points[0]).toMatchObject({ maximumComplexity: 1, highComplexityFunctions: 0, largeFiles: 0, deepNestingFiles: 0, functionCount: 1 });
    expect(trend.points[1]).toMatchObject({ maximumComplexity: 18, highComplexityFunctions: 1, largeFiles: 1, functionCount: 2 });
    expect(trend.points[1]?.averageComplexity).toBe(9.5);
    // route() spans 21 lines and build() 3: the average of the measured functions.
    expect(trend.points[1]?.averageFunctionLength).toBe(12);
    expect(trend.functionCoverage).toBe(1);
    expect(trend.parserChanges).toEqual([]);

    // No function at all: averages are unknown, not zero.
    const { tenant: other, project: bare } = await setup('grace@example.com', 'Grace');
    await analyze(other, bare.id, [{ path: 'src/data.ts', content: FILLER }], daysAgo(1));
    expect((await getComplexityTrend(other, bare.id, ALL, NOW)).points[0]).toMatchObject({ averageComplexity: null, maximumComplexity: null, averageFunctionLength: null, functionCount: 0 });
  });

  it('marks a change of parser version', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, BASE, daysAgo(10));
    await analyze(tenant, project.id, BASE, daysAgo(1));
    await db.analysisFile.updateMany({ where: { analysisId: first, parser: { not: null } }, data: { parser: 'typescript@0.0.1' } });
    await writeTrendSnapshot(db, first);
    const analytics = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    expect(analytics.complexity.parserChanges).toEqual([expect.objectContaining({ number: 2, from: 'typescript@0.0.1' })]);
    expect(analytics.overview?.averageComplexityDelta).toBeNull();
    expect(analytics.insights.insights.map((insight) => insight.type)).toContain('PARSER_CHANGED');
  });

  it('gives language shares by files and by code lines separately', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(10));
    const second = await analyze(tenant, project.id, [...BASE, { path: 'web/more.js', content: VIEW }, { path: 'docs/readme.md', content: '# Read me\n' }], daysAgo(1));
    const history = await getLanguageHistory(tenant, project.id, ALL, NOW);
    expect(history.languages).toEqual(['typescript', 'javascript']);
    const parsed = await db.analysisFile.findMany({ where: { analysisId: second, parserStatus: 'PARSED' }, select: { language: true, codeLines: true } });
    const codeLines = (language: string) => parsed.filter((file) => file.language === language).reduce((sum, file) => sum + (file.codeLines ?? 0), 0);
    const latest = history.points[1];
    // Only parsed files count: the markdown file is not part of either distribution.
    expect(latest?.files).toMatchObject({ total: 4, values: { typescript: 2, javascript: 2 }, percent: { typescript: 50, javascript: 50 } });
    expect(latest?.lines.values).toEqual({ typescript: codeLines('typescript'), javascript: codeLines('javascript') });
    expect(latest?.lines.total).toBe(codeLines('typescript') + codeLines('javascript'));
    expect(latest?.lines.percent.typescript).toBeGreaterThan(90);
    expect(history.points[0]?.files).toMatchObject({ total: 3, values: { typescript: 2, javascript: 1 }, percent: { typescript: 66.7, javascript: 33.3 } });
  });
});

describe('date ranges', () => {
  it('applies each range to the analyses of the project', async () => {
    const { tenant, project } = await setup();
    for (const days of [100, 40, 20, 3]) await analyze(tenant, project.id, BASE, daysAgo(days));
    const count = async (input: object) => (await getIssueTrend(tenant, project.id, input, NOW)).points.map((point) => point.number);
    expect(await count({ range: '7d' })).toEqual([4]);
    expect(await count({ range: '30d' })).toEqual([3, 4]);
    expect(await count({ range: '90d' })).toEqual([2, 3, 4]);
    expect(await count({})).toEqual([2, 3, 4]);
    expect(await count({ range: '6m' })).toEqual([1, 2, 3, 4]);
    expect(await count({ range: 'all' })).toEqual([1, 2, 3, 4]);
    const day = (days: number) => daysAgo(days).toISOString().slice(0, 10);
    expect(await count({ range: 'custom', from: day(45), to: day(10) })).toEqual([2, 3]);
    expect(await count({ range: 'custom', from: day(20), to: day(20) })).toEqual([3]);
    expect(await count({ range: 'custom', from: day(60), to: day(50) })).toEqual([]);

    // The numbers above the charts cover the same range.
    const overview = await getAnalyticsOverview(tenant, project.id, { range: '30d' }, NOW);
    expect(overview).toMatchObject({ analyses: 2, totalAnalyses: 4, activity: { COMPLETED: 2, FAILED: 0, CANCELLED: 0, TIMED_OUT: 0 }, branch: 'main' });
    expect(overview.overview).toMatchObject({ number: 4, comparedWith: { number: 3 } });
    expect(overview.lastAnalysis).toMatchObject({ number: 4 });
    // A range without analyses is empty, not zero.
    const none = await getProjectAnalytics(tenant, project.id, { range: 'custom', from: day(60), to: day(50) }, NOW);
    expect(none).toMatchObject({ analyses: 0, overview: null, totalAnalyses: 4 });
    expect(none.health.points).toEqual([]);
  });

  it('counts the days of a custom range in the viewer\'s time zone', async () => {
    const { tenant, project } = await setup();
    // 22:30 UTC on 3 March is already 01:30 on 4 March in Istanbul and still 14:30 on 3 March in Los Angeles.
    await analyze(tenant, project.id, BASE, new Date('2026-03-03T22:30:00.000Z'));
    const on = async (date: string, tz?: string) => (await getIssueTrend(tenant, project.id, { range: 'custom', from: date, to: date, ...(tz ? { tz } : {}) }, NOW)).points.length;
    expect(await on('2026-03-03')).toBe(1);
    expect(await on('2026-03-04')).toBe(0);
    expect(await on('2026-03-04', 'Europe/Istanbul')).toBe(1);
    expect(await on('2026-03-03', 'Europe/Istanbul')).toBe(0);
    expect(await on('2026-03-03', 'America/Los_Angeles')).toBe(1);
  });

  it('resolves ranges to exact instants', () => {
    const now = new Date('2026-03-10T21:30:00.000Z');
    expect(resolveRange({ range: '7d', tz: 'UTC' }, now)).toMatchObject({ from: new Date('2026-03-04T00:00:00.000Z'), to: now });
    // In Istanbul (UTC+3) it is already 11 March.
    expect(resolveRange({ range: '7d', tz: 'Europe/Istanbul' }, now).from).toEqual(new Date('2026-03-04T21:00:00.000Z'));
    expect(resolveRange({ range: '30d', tz: 'UTC' }, now).from).toEqual(new Date('2026-02-09T00:00:00.000Z'));
    expect(resolveRange({ range: '6m', tz: 'UTC' }, now).from).toEqual(new Date('2025-09-10T00:00:00.000Z'));
    expect(resolveRange({ range: '12m', tz: 'UTC' }, now).from).toEqual(new Date('2025-03-10T00:00:00.000Z'));
    expect(resolveRange({ range: 'all', tz: 'UTC' }, now).from).toBeNull();
    expect(resolveRange({ range: 'custom', from: '2026-01-01', to: '2026-01-31', tz: 'America/New_York' }, now)).toMatchObject({ from: new Date('2026-01-01T05:00:00.000Z'), to: new Date('2026-02-01T04:59:59.999Z') });
    // Across a daylight-saving change the day still starts at local midnight.
    expect(zonedDayStart({ year: 2026, month: 3, day: 8 }, 'America/New_York')).toEqual(new Date('2026-03-08T05:00:00.000Z'));
    expect(zonedDayStart({ year: 2026, month: 3, day: 9 }, 'America/New_York')).toEqual(new Date('2026-03-09T04:00:00.000Z'));
    expect(zonedDay(new Date('2026-03-03T22:30:00.000Z'), 'Europe/Istanbul')).toEqual({ year: 2026, month: 3, day: 4 });
  });

  it('refuses ranges and filters that are not valid', async () => {
    const { tenant, project } = await setup();
    const bad = [
      { range: 'custom' },
      { range: 'custom', from: '2026-03-10', to: '2026-03-01' },
      { range: 'custom', from: '2026-02-30', to: '2026-03-01' },
      { range: 'custom', from: '2000-01-01', to: '2026-01-01' },
      { range: 'yesterday' },
      { tz: 'Mars/Olympus' },
      { severity: 'URGENT' },
      { category: 'NOT_A_CATEGORY' },
      { language: "ts'; DROP TABLE analyses;--" },
      { status: 'RUNNING' },
      { range: ['7d', '30d'] },
    ];
    for (const input of bad) await expect(getIssueTrend(tenant, project.id, input as never, NOW), JSON.stringify(input)).rejects.toBeInstanceOf(z.ZodError);
    await expect(getFileHistory(tenant, project.id, { ...ALL }, NOW)).rejects.toBeInstanceOf(z.ZodError);
  });
});

describe('filters', () => {
  it('never mixes the analyses of different branches', async () => {
    const { tenant, project } = await setup();
    const main1 = await analyze(tenant, project.id, BASE, daysAgo(30));
    const develop = await analyze(tenant, project.id, MOVED, daysAgo(20));
    const main2 = await analyze(tenant, project.id, BASE, daysAgo(10));
    await db.analysis.update({ where: { id: develop }, data: { branch: 'develop' } });
    for (const id of [main1, develop, main2]) await writeTrendSnapshot(db, id);

    const main = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    expect(main).toMatchObject({ branch: 'main', totalAnalyses: 2, branches: [{ name: 'develop', analyses: 1 }, { name: 'main', analyses: 2 }] });
    expect(main.issues.points.map((point) => point.analysisId)).toEqual([main1, main2]);
    // main #3 is compared with main #1, not with the develop analysis that ran in between.
    expect(main.lifecycle.points[1]).toMatchObject({ baseline: false, new: 0, disappeared: 0, reappeared: 0, persistent: (await fingerprints(main2)).size });

    const other = await getProjectAnalytics(tenant, project.id, { ...ALL, branch: 'develop' }, NOW);
    expect(other).toMatchObject({ branch: 'develop', totalAnalyses: 1, lastAnalysis: { number: 2 } });
    expect(other.issues.points.map((point) => point.analysisId)).toEqual([develop]);
    expect(other.lifecycle.points[0]).toMatchObject({ baseline: true, new: null });
    expect((await getProjectAnalytics(tenant, project.id, { ...ALL, branch: 'release' }, NOW)).analyses).toBe(0);
  });

  it('narrows issue counts by severity, category and language, and leaves the score alone', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, BASE, daysAgo(10));
    const second = await analyze(tenant, project.id, MOVED, daysAgo(1));
    const whole = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    const count = (analysisId: string, where: object) => db.analysisIssue.count({ where: { analysisId, ...where } });

    const js = await getProjectAnalytics(tenant, project.id, { ...ALL, language: 'javascript' }, NOW);
    expect(js.issueFiltered).toBe(true);
    expect(js.issues.points.map((point) => point.detected)).toEqual([await count(first, { language: 'javascript' }), await count(second, { language: 'javascript' })]);
    expect(js.issues.points[1]?.detected).toBe(1);
    expect(js.lifecycle.points[1]).toMatchObject({ new: 0, persistent: 1, disappeared: 0 });
    expect(js.health.points.map((point) => point.score)).toEqual(whole.health.points.map((point) => point.score));
    // Complexity follows the language too: the JavaScript file has no function.
    expect(js.complexity.points[1]).toMatchObject({ functionCount: 0, averageComplexity: null });
    expect(js.hotspots.files.map((file) => file.filePath)).toEqual(['web/view.js']);

    const high = await getProjectAnalytics(tenant, project.id, { ...ALL, severity: 'HIGH' }, NOW);
    expect(high.issues.points[1]).toMatchObject({ detected: await count(second, { severity: 'HIGH' }), medium: 0, low: 0, info: 0, critical: 0 });
    expect(high.issues.points[1]?.detected).toBe(high.issues.points[1]?.high);

    const params = await getProjectAnalytics(tenant, project.id, { ...ALL, category: 'EXCESSIVE_PARAMETERS' }, NOW);
    expect(params.issues.points.map((point) => point.detected)).toEqual([1, 0]);
    expect(params.lifecycle.points[1]).toMatchObject({ disappeared: 1, new: 0, persistent: 0 });
    expect(params.remediation.points.map((point) => point.remainingEffort)).toEqual([(await issueOf(first, 'complexity/excessive-parameters')).effortMinutes, 0]);

    // Filtered and unfiltered counts come from the same queries: the parts add up to the whole.
    const parts = await Promise.all(['typescript', 'javascript'].map((language) => getIssueTrend(tenant, project.id, { ...ALL, language }, NOW)));
    expect(parts.reduce((sum, part) => sum + (part.points[1]?.detected ?? 0), 0)).toBe(whole.issues.points[1]?.detected);
  });

  it('shows no results for analyses that did not complete, and counts them as activity', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(5));
    const failed = await startAnalysis(tenant, project.id);
    await db.analysisJob.deleteMany({ where: { analysisId: failed.id } });
    await db.analysis.update({ where: { id: failed.id }, data: { status: 'FAILED', branch: 'main', finishedAt: daysAgo(2) } });

    const all = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    expect(all).toMatchObject({ analyses: 1, totalAnalyses: 2, activity: { COMPLETED: 1, FAILED: 1 }, hasResults: true });
    const onlyFailed = await getProjectAnalytics(tenant, project.id, { ...ALL, status: 'FAILED' }, NOW);
    expect(onlyFailed).toMatchObject({ analyses: 0, hasResults: false, overview: null, activity: { COMPLETED: 0, FAILED: 1 } });
    expect((await getProjectAnalytics(tenant, project.id, { ...ALL, status: 'COMPLETED' }, NOW)).analyses).toBe(1);
  });
});

describe('hotspots and remediation', () => {
  it('follows the files with the most issues, by path, without inventing a history', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(30));
    await analyze(tenant, project.id, SIMPLER, daysAgo(20));
    const third = await analyze(tenant, project.id, MOVED, daysAgo(1));
    const hotspots = await getHotspotHistory(tenant, project.id, ALL, NOW);
    expect(hotspots).toMatchObject({ matchedBy: 'PATH_AND_MOVES', head: { analysisId: third, number: 3 }, base: { number: 2 } });
    const app = hotspots.files[0];
    expect(app).toMatchObject({ filePath: 'src/app.ts', issues: 2, previousIssues: 1, existedBefore: true, maxComplexity: 18, analysesWithIssues: 3, firstDetectedAt: daysAgo(30).toISOString(), lastDetectedAt: daysAgo(1).toISOString() });
    expect(app?.bySeverity).toMatchObject({ HIGH: 1, INFO: 1 });
    // extra.ts did not exist before: its previous count is unknown, not zero.
    expect(hotspots.files.find((file) => file.filePath === 'src/extra.ts')).toMatchObject({ issues: 1, previousIssues: null, existedBefore: false, analysesWithIssues: 1 });
    expect(hotspots.files.find((file) => file.filePath === 'src/util.ts')).toBeUndefined();

    const util = await getFileHistory(tenant, project.id, { ...ALL, path: 'src/util.ts' }, NOW);
    expect(util.points.map((point) => [point.number, point.present, point.issues])).toEqual([[1, true, 1], [2, true, 1], [3, false, null]]);
    expect(util).toMatchObject({ matchedBy: 'PATH_AND_MOVES', presentIn: 2, absentAtEnd: true, appearsAfterStart: null });
    const extra = await getFileHistory(tenant, project.id, { ...ALL, path: 'src/extra.ts' }, NOW);
    expect(extra.points.map((point) => point.issues)).toEqual([null, null, 1]);
    expect(extra).toMatchObject({ appearsAfterStart: 3, absentAtEnd: false });
    const appHistory = await getFileHistory(tenant, project.id, { ...ALL, path: 'src/app.ts' }, NOW);
    expect(appHistory.points.map((point) => [point.issues, point.maxComplexity])).toEqual([[2, 18], [1, null], [2, 18]]);
    expect((await getFileHistory(tenant, project.id, { ...ALL, path: 'no/such/file.ts' }, NOW)).presentIn).toBe(0);

    // A file with issues now and none in the analysis before it is a new hotspot.
    const insights = await getHistoricalInsights(tenant, project.id, ALL, NOW);
    expect(insights.insights.find((insight) => insight.type === 'NEW_HOTSPOTS')).toBeUndefined();
    await analyze(tenant, project.id, MOVED.map((entry) => (entry.path === 'web/view.js' ? { ...entry, content: "export default 'banner';\n" } : entry)), daysAgo(0.5));
    await analyze(tenant, project.id, MOVED, daysAgo(0.2));
    expect((await getHistoricalInsights(tenant, project.id, ALL, NOW)).insights).toContainEqual({ type: 'NEW_HOTSPOTS', tone: 'negative', values: { count: 1 } });
  });

  it('reports estimated effort with P08\'s methodology, apart from manual changes', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, BASE, daysAgo(10));
    const second = await analyze(tenant, project.id, MOVED, daysAgo(1));
    const progress = await getRemediationProgress(tenant, project.id, ALL, NOW);
    for (const [index, analysisId] of [first, second].entries()) {
      const score = await getDebtScore(tenant, analysisId);
      expect(progress.points[index]).toMatchObject({ remainingEffort: score.current?.estimatedEffortMinutes, detectedEffort: score.recorded?.estimatedEffortMinutes, unresolvedIssues: score.current?.totalIssues });
    }
    const gone = await issueOf(first, 'complexity/excessive-parameters');
    const added = await issueOf(second, 'maintainability/todo-marker');
    expect(progress.points[0]).toMatchObject({ newEffort: null, removedEffort: null });
    expect(progress.points[1]).toMatchObject({ newEffort: (await db.analysisIssue.findFirstOrThrow({ where: { analysisId: second, filePath: 'src/extra.ts' } })).effortMinutes, removedEffort: gone.effortMinutes });
    expect(added.effortMinutes).toBeGreaterThan(0);
    expect(progress.window).toMatchObject({ comparedAnalyses: 1, resolvedInCode: 1, markedResolved: 0, removedEffort: gone.effortMinutes });
    expect(progress.change).toMatchObject({ from: progress.points[0]?.remainingEffort, to: progress.points[1]?.remainingEffort, comparable: true });
    expect(progress.latest).toMatchObject({ number: 2, totalEffort: progress.points[1]?.detectedEffort, remainingEffort: progress.points[1]?.remainingEffort });
  });
});

describe('historical insights', () => {
  it('states exactly the differences between the two latest analyses', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(10));
    await analyze(tenant, project.id, SIMPLER, daysAgo(1));
    const analytics = await getProjectAnalytics(tenant, project.id, ALL, NOW);
    const [before, after] = analytics.issues.points as [(typeof analytics.issues.points)[number], (typeof analytics.issues.points)[number]];
    const [scoreBefore, scoreAfter] = analytics.health.points.map((point) => point.score as number) as [number, number];
    const [effortBefore, effortAfter] = analytics.remediation.points.map((point) => point.remainingEffort) as [number, number];
    expect(analytics.insights.head).toMatchObject({ number: 2 });
    expect(analytics.insights.base).toMatchObject({ number: 1 });
    expect(analytics.insights.insights).toEqual([
      { type: 'SCORE_IMPROVED', tone: 'positive', values: { points: scoreAfter - scoreBefore, from: scoreBefore, to: scoreAfter } },
      { type: 'ISSUES_DECREASED', tone: 'positive', values: { count: before.unresolved - after.unresolved, from: before.unresolved, to: after.unresolved } },
      { type: 'EFFORT_DECREASED', tone: 'positive', values: { minutes: effortBefore - effortAfter, from: effortBefore, to: effortAfter } },
      { type: 'ISSUES_DISAPPEARED', tone: 'positive', values: { count: 1 } },
      { type: 'COMPLEXITY_REDUCED', tone: 'positive', values: { from: 9.5, to: 1 } },
    ]);
    expect(before.unresolved - after.unresolved).toBe(1);
    expect(analytics.overview).toMatchObject({ scoreDelta: scoreAfter - scoreBefore, unresolvedDelta: -1, remainingEffortDelta: effortAfter - effortBefore, averageComplexityDelta: -8.5 });

    // The reverse change reads the other way, with the same numbers.
    await analyze(tenant, project.id, BASE, daysAgo(0.5));
    const worse = (await getHistoricalInsights(tenant, project.id, ALL, NOW)).insights;
    expect(worse.map((insight) => [insight.type, insight.tone])).toEqual([['SCORE_DECREASED', 'negative'], ['ISSUES_INCREASED', 'negative'], ['EFFORT_INCREASED', 'negative'], ['ISSUES_REAPPEARED', 'negative'], ['COMPLEXITY_INCREASED', 'negative']]);
    expect(worse[1]?.values).toEqual({ count: 1, from: after.unresolved, to: before.unresolved });
  });

  it('says nothing when nothing changed', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(10));
    await analyze(tenant, project.id, BASE, daysAgo(1));
    const insights = await getHistoricalInsights(tenant, project.id, ALL, NOW);
    expect(insights.head).toMatchObject({ number: 2 });
    expect(insights.insights).toEqual([]);
  });

  it('reports a rise in critical issues only when there is one', () => {
    const point = (overrides: Partial<TrendPoint>): TrendPoint => ({
      analysisId: 'a', number: 1, date: '2026-01-01T00:00:00.000Z', commitSha: null, previousAnalysisId: null, scoreStatus: 'OK', score: 80, methodologyVersion: 2, rulesSignature: 'r', parserSignature: 'p', excludedRules: 0,
      issues: { detected: 4, open: 4, acknowledged: 0, resolved: 0, ignored: 0, unresolved: 4, critical: 1, high: 1, medium: 1, low: 1, info: 0 },
      lifecycle: null, manual: { resolved: 0, ignored: 0, reopened: 0 }, effort: { remaining: 100, detected: 100 },
      files: { totalFiles: 1, analyzedFiles: 1, totalLines: 10, codeLines: 10, functionCount: 1, functionsMeasured: 1, averageComplexity: 2, maximumComplexity: 2, averageFunctionLength: 5, highComplexityFunctions: 0, largeFiles: 0, deepNestingFiles: 0 },
      languages: [], ...overrides,
    });
    const base = point({});
    const more = point({ analysisId: 'b', number: 2, issues: { ...base.issues, critical: 3, high: 0, medium: 0 } });
    expect(historicalInsights([base, more]).insights).toEqual([{ type: 'CRITICAL_INCREASED', tone: 'negative', values: { count: 2, from: 1, to: 3 } }]);
    expect(historicalInsights([more, base]).insights).toEqual([{ type: 'CRITICAL_DECREASED', tone: 'positive', values: { count: 2, from: 3, to: 1 } }]);
    expect(historicalInsights([base, point({ analysisId: 'b', number: 2 })]).insights).toEqual([]);
    // An analysis without a score gives no statement about the score.
    expect(historicalInsights([base, point({ analysisId: 'b', number: 2, score: null, scoreStatus: 'INSUFFICIENT_DATA' })]).insights).toEqual([]);
    expect(historicalInsights([base]).insights).toEqual([]);
  });
});

describe('snapshots', () => {
  it('writes one snapshot per completed analysis, with where it came from', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, BASE);
    const second = await analyze(tenant, project.id, MOVED);
    const rows = await db.analysisTrendSnapshot.findMany({ where: { projectId: project.id }, orderBy: { snapshotDate: 'asc' } });
    expect(rows.map((row) => row.analysisId)).toEqual([first, second]);
    const [analysis, score] = await Promise.all([db.analysis.findUniqueOrThrow({ where: { id: second } }), getDebtScore(tenant, second)]);
    expect(rows[1]).toMatchObject({
      organizationId: tenant.organizationId,
      branch: 'main',
      snapshotDate: analysis.finishedAt,
      previousAnalysisId: first,
      methodologyVersion: score.recorded?.methodologyVersion,
      technicalDebtScore: score.current?.score,
      totalIssues: score.recorded?.totalIssues,
      estimatedEffortMinutes: score.current?.estimatedEffortMinutes,
      criticalIssues: score.current?.counts.critical,
      highIssues: score.current?.counts.high,
      mediumIssues: score.current?.counts.medium,
      lowIssues: score.current?.counts.low,
      infoIssues: score.current?.counts.info,
      analyzedFiles: analysis.filesAnalyzed,
      codeLines: analysis.linesOfCode,
      newIssues: 1,
      disappearedIssues: 1,
    });
    expect(rows[0]).toMatchObject({ previousAnalysisId: null, newIssues: null, disappearedIssues: null });
    expect(rows[0]?.rulesSignature).toBe(rows[1]?.rulesSignature);
    expect(rows[1]?.parserSignature).toMatch(/^typescript@/);
  });

  it('is idempotent and can be rebuilt from the analyses', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(20));
    const second = await analyze(tenant, project.id, MOVED, daysAgo(10));
    await updateIssueStatus(tenant, (await issueOf(second, 'complexity/high-cyclomatic')).id, { status: 'RESOLVED' });
    const strip = (rows: Record<string, unknown>[]) => rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !['id', 'createdAt', 'updatedAt'].includes(key))));
    const read = async () => strip(await db.analysisTrendSnapshot.findMany({ where: { projectId: project.id }, orderBy: { snapshotDate: 'asc' } }));
    const original = await read();
    const before = await getProjectAnalytics(tenant, project.id, ALL, NOW);

    for (let round = 0; round < 2; round += 1) expect(await writeTrendSnapshot(db, second)).toBe(true);
    expect(await read()).toEqual(original);

    // Deleted snapshots are rebuilt, oldest first, and give the same analytics.
    await db.analysisTrendSnapshot.deleteMany({ where: { projectId: project.id } });
    expect(await ensureTrendSnapshots(db, tenant.organizationId, project.id, 1)).toEqual({ built: 1, pending: 1 });
    expect(await getProjectAnalytics(tenant, project.id, ALL, NOW)).toEqual(before);
    expect(await read()).toEqual(original);
    expect(await ensureTrendSnapshots(db, tenant.organizationId, project.id)).toEqual({ built: 0, pending: 0 });
  });

  it('keeps earlier analyses untouched by later ones, and has no snapshot without results', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, BASE, daysAgo(10));
    const frozen = await db.analysisTrendSnapshot.findUniqueOrThrow({ where: { analysisId: first } });
    const issues = await db.analysisIssue.count({ where: { analysisId: first } });
    await analyze(tenant, project.id, SIMPLER, daysAgo(1));
    expect(await db.analysisIssue.count({ where: { analysisId: first } })).toBe(issues);
    expect(await db.analysisTrendSnapshot.findUniqueOrThrow({ where: { analysisId: first } })).toEqual(frozen);

    // An analysis whose results are cleared (it is being run again) leaves the trends.
    await clearAnalysisResults(db, first);
    expect(await db.analysisTrendSnapshot.count({ where: { analysisId: first } })).toBe(0);
    expect(await writeTrendSnapshot(db, first)).toBe(false);
    expect((await getIssueTrend(tenant, project.id, ALL, NOW)).points.map((point) => point.number)).toEqual([2]);
    expect(await writeTrendSnapshot(db, 'missing')).toBe(false);
  });
});

describe('access', () => {
  it('answers only for projects of the caller\'s organization', async () => {
    const ada = await setup();
    const grace = await setup('grace@example.com', 'Grace');
    await analyze(ada.tenant, ada.project.id, BASE, daysAgo(10));
    await analyze(ada.tenant, ada.project.id, MOVED, daysAgo(1));
    await analyze(grace.tenant, grace.project.id, SIMPLER, daysAgo(1));

    const calls = [getProjectAnalytics, getAnalyticsOverview, getHealthTrend, getIssueTrend, getIssueLifecycleTrend, getComplexityTrend, getLanguageHistory, getHotspotHistory, getRemediationProgress, getHistoricalInsights];
    for (const call of calls) {
      await expect(call(grace.tenant, ada.project.id, ALL, NOW), call.name).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(call(ada.tenant, ada.project.id, ALL, NOW), call.name).resolves.toMatchObject({ analyses: 2 });
    }
    await expect(getFileHistory(grace.tenant, ada.project.id, { ...ALL, path: 'src/app.ts' }, NOW)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(loadAnalyticsWindow(grace.tenant, ada.project.id, ALL, NOW)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // The precomputed rows are scoped the same way: each organization reads only its own.
    const own = await getProjectAnalytics(grace.tenant, grace.project.id, ALL, NOW);
    expect(own.analyses).toBe(1);
    const adaIds = (await db.analysisTrendSnapshot.findMany({ where: { organizationId: ada.tenant.organizationId }, select: { analysisId: true } })).map((row) => row.analysisId);
    expect(adaIds).toHaveLength(2);
    expect(own.issues.points.some((point) => adaIds.includes(point.analysisId))).toBe(false);
    // Asking for another organization's file path through one's own project finds nothing.
    expect((await getFileHistory(grace.tenant, grace.project.id, { ...ALL, path: 'src/extra.ts' }, NOW)).presentIn).toBe(0);

    // A member of the organization may read its analytics.
    const linus = await signUp('Linus', 'linus@example.com');
    const member = await addMember(ada.tenant.organizationId, linus.tenant.userId, 'MEMBER');
    await expect(getProjectAnalytics(member.tenant, ada.project.id, ALL, NOW)).resolves.toMatchObject({ analyses: 2 });
  });
});

describe('function totals', () => {
  it('measures every function of a file, not only the stored ones', async () => {
    const { tenant, project } = await setup();
    // 60 small functions and one complex one: more than the engine stores per file.
    const many = `${lines(60, (i) => `export function small${i}(value: number) {\n  return value + ${i};\n}`)}\n${complex('route', 18)}`;
    const id = await analyze(tenant, project.id, [{ path: 'src/many.ts', content: many }], daysAgo(5));
    const file = await db.analysisFile.findFirstOrThrow({ where: { analysisId: id, filePath: 'src/many.ts' } });
    expect((file.functions as unknown[]).length).toBe(50);
    expect(file).toMatchObject({ functionCount: 61, totalFunctionLength: 60 * 3 + 21, highComplexityFunctions: 1 });

    const exact = await getComplexityTrend(tenant, project.id, ALL, NOW);
    expect(exact.points[0]).toMatchObject({ functionCount: 61, functionsMeasured: 61, highComplexityFunctions: 1, averageFunctionLength: Math.round((201 / 61) * 100) / 100 });
    expect(exact).toMatchObject({ functionCoverage: 1, partialAnalyses: [] });

    // An analysis made before the totals existed: only its stored functions can be read, and that is said.
    await db.analysisFile.updateMany({ where: { analysisId: id }, data: { totalFunctionLength: null, highComplexityFunctions: null } });
    await writeTrendSnapshot(db, id);
    const partial = await getComplexityTrend(tenant, project.id, ALL, NOW);
    expect(partial.points[0]).toMatchObject({ functionCount: 61, functionsMeasured: 50, highComplexityFunctions: 1 });
    expect(partial.partialAnalyses).toEqual([{ analysisId: id, number: 1 }]);
    expect(partial.functionCoverage).toBeLessThan(1);
  });
});

describe('moved and renamed files', () => {
  const three = (suffix: string) => `export function alpha${suffix}(a: number) {\n  return a;\n}\nexport function beta${suffix}(a: number, b: number) {\n  if (a > b) { return a; }\n  return b;\n}\nexport function gamma${suffix}() {\n  return 1;\n}\n`;
  const SERVICE = `// TODO: split the service\nimport { build } from './util';\n${three('')}export const made = build;\n`;

  it('follows a file moved with identical content, and one whose imports were rewritten', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, [...BASE, { path: 'src/service.ts', content: SERVICE }], daysAgo(20));
    // util.ts moves unchanged; service.ts moves and its import path is rewritten.
    const moved: ArchiveEntry[] = [
      ...BASE.filter((entry) => entry.path !== 'src/util.ts'),
      { path: 'src/lib/util.ts', content: WIDE },
      { path: 'src/core/service.ts', content: SERVICE.replace("'./util'", "'../lib/util'") },
    ];
    const second = await analyze(tenant, project.id, moved, daysAgo(10));
    const third = await analyze(tenant, project.id, moved, daysAgo(1));

    const util = await getFileHistory(tenant, project.id, { ...ALL, path: 'src/lib/util.ts' }, NOW);
    expect(util.points.map((point) => [point.path, point.present, point.issues])).toEqual([['src/util.ts', true, 1], ['src/lib/util.ts', true, 1], ['src/lib/util.ts', true, 1]]);
    expect(util.renames).toEqual([{ analysisId: second, number: 2, from: 'src/util.ts', to: 'src/lib/util.ts', match: 'CONTENT' }]);
    expect(util).toMatchObject({ presentIn: 3, appearsAfterStart: null, absentAtEnd: false, movedTo: null });

    const service = await getFileHistory(tenant, project.id, { ...ALL, path: 'src/core/service.ts' }, NOW);
    expect(service.renames).toEqual([{ analysisId: second, number: 2, from: 'src/service.ts', to: 'src/core/service.ts', match: 'STRUCTURE' }]);
    expect(service.points.map((point) => point.present)).toEqual([true, true, true]);

    // Asked by its old path, the history ends and says where the file went.
    const old = await getFileHistory(tenant, project.id, { ...ALL, path: 'src/util.ts' }, NOW);
    expect(old).toMatchObject({ presentIn: 1, absentAtEnd: true, movedTo: { from: 'src/util.ts', to: 'src/lib/util.ts', match: 'CONTENT', number: 2 }, renames: [] });

    // In the comparison of the two latest analyses nothing moved.
    expect((await getHotspotHistory(tenant, project.id, ALL, NOW)).files.every((file) => file.movedFrom === null)).toBe(true);
    // Against the first analysis, a moved file has a previous count instead of an unknown one.
    await db.analysis.update({ where: { id: third }, data: { finishedAt: daysAgo(30) } });
    await writeTrendSnapshot(db, third);
    await writeTrendSnapshot(db, first);
    await writeTrendSnapshot(db, second);
    const hotspots = await getHotspotHistory(tenant, project.id, ALL, NOW);
    expect(hotspots).toMatchObject({ head: { analysisId: second }, base: { analysisId: first } });
    expect(hotspots.files.find((file) => file.filePath === 'src/lib/util.ts')).toMatchObject({ previousIssues: 1, existedBefore: true, movedFrom: { path: 'src/util.ts', match: 'CONTENT' } });
    expect(hotspots.files.find((file) => file.filePath === 'src/core/service.ts')).toMatchObject({ previousIssues: 1, movedFrom: { path: 'src/service.ts', match: 'STRUCTURE' } });
    expect((await getHistoricalInsights(tenant, project.id, ALL, NOW)).insights.find((insight) => insight.type === 'NEW_HOTSPOTS')).toBeUndefined();
  });

  it('does not link files when the match is ambiguous, rewritten, or unknown', async () => {
    const { tenant, project } = await setup();
    const twins: ArchiveEntry[] = [{ path: 'a/one.ts', content: WIDE }, { path: 'a/two.ts', content: WIDE }, { path: 'a/keep.ts', content: `// TODO: keep\n${three('K')}` }];
    await analyze(tenant, project.id, twins, daysAgo(20));
    // Both twins vanish and one identical file appears: which one moved cannot be known.
    // keep.ts moves but one of its functions changed: neither hash matches.
    await analyze(tenant, project.id, [{ path: 'b/one.ts', content: WIDE }, { path: 'b/keep.ts', content: `// TODO: keep\n${three('K').replace('return 1;', 'return 2;\n  // changed')}` }], daysAgo(10));
    const one = await getFileHistory(tenant, project.id, { ...ALL, path: 'b/one.ts' }, NOW);
    expect(one).toMatchObject({ renames: [], appearsAfterStart: 2, presentIn: 1 });
    expect(one.points.map((point) => point.path)).toEqual(['b/one.ts', 'b/one.ts']);
    expect(await getFileHistory(tenant, project.id, { ...ALL, path: 'b/keep.ts' }, NOW)).toMatchObject({ renames: [], appearsAfterStart: 2 });
    expect(await getFileHistory(tenant, project.id, { ...ALL, path: 'a/one.ts' }, NOW)).toMatchObject({ absentAtEnd: true, movedTo: null });

    // Analyses made before hashes were stored: an identical file at a new path is not linked.
    const other = await setup('grace@example.com', 'Grace');
    const before = await analyze(other.tenant, other.project.id, BASE, daysAgo(20));
    await db.analysisFile.updateMany({ where: { analysisId: before }, data: { contentHash: null, structureHash: null } });
    await analyze(other.tenant, other.project.id, [...BASE.filter((entry) => entry.path !== 'src/util.ts'), { path: 'src/lib/util.ts', content: WIDE }], daysAgo(10));
    expect(await getFileHistory(other.tenant, other.project.id, { ...ALL, path: 'src/lib/util.ts' }, NOW)).toMatchObject({ renames: [], appearsAfterStart: 2 });
  });
});

describe('insights over the range', () => {
  const point = (overrides: Partial<TrendPoint>): TrendPoint => ({
    analysisId: 'a', number: 1, date: '2026-01-01T00:00:00.000Z', commitSha: null, previousAnalysisId: null, scoreStatus: 'OK', score: 80, methodologyVersion: 2, rulesSignature: 'r', parserSignature: 'p', excludedRules: 0,
    issues: { detected: 4, open: 4, acknowledged: 0, resolved: 0, ignored: 0, unresolved: 4, critical: 1, high: 1, medium: 1, low: 1, info: 0 },
    lifecycle: null, manual: { resolved: 0, ignored: 0, reopened: 0 }, effort: { remaining: 100, detected: 100 },
    files: { totalFiles: 1, analyzedFiles: 1, totalLines: 10, codeLines: 10, functionCount: 1, functionsMeasured: 1, averageComplexity: 2, maximumComplexity: 2, averageFunctionLength: 5, highComplexityFunctions: 0, largeFiles: 0, deepNestingFiles: 0 },
    languages: [], ...overrides,
  });
  const moved = (values: Partial<NonNullable<TrendPoint['lifecycle']>>) => ({ new: 0, reappeared: 0, persistent: 0, disappeared: 0, unverifiedGone: 0, newEffort: 0, removedEffort: 0, ...values });

  it('needs three analyses and says nothing when nothing differs', () => {
    const a = point({});
    expect(rangeInsights([])).toBeNull();
    expect(rangeInsights([a, point({ analysisId: 'b', number: 2, score: 50 })])).toBeNull();
    expect(rangeInsights([a, point({ analysisId: 'b', number: 2 }), point({ analysisId: 'c', number: 3 })])).toMatchObject({ first: { number: 1 }, last: { number: 3 }, analyses: 3, insights: [] });
    expect(historicalInsights([a, point({ analysisId: 'b', number: 2 })]).range).toBeNull();
  });

  it('compares the first analysis with the latest and totals what happened between them', () => {
    const a = point({ lifecycle: moved({ new: 9, disappeared: 9 }) });
    const b = point({ analysisId: 'b', number: 2, score: 92, lifecycle: moved({ new: 1, disappeared: 3 }) });
    const c = point({ analysisId: 'c', number: 3, score: 85, lifecycle: moved({ new: 2, disappeared: 1, reappeared: 1 }), issues: { ...a.issues, unresolved: 3 }, effort: { remaining: 70, detected: 70 }, files: { ...a.files, averageComplexity: 1.5 } });
    expect(rangeInsights([a, b, c])?.insights).toEqual([
      { type: 'RANGE_SCORE_IMPROVED', tone: 'positive', values: { points: 5, from: 80, to: 85 } },
      { type: 'RANGE_BEST_SCORE', tone: 'neutral', values: { score: 92, number: 2, current: 85 } },
      { type: 'RANGE_ISSUES_DECREASED', tone: 'positive', values: { count: 1, from: 4, to: 3 } },
      { type: 'RANGE_EFFORT_DECREASED', tone: 'positive', values: { minutes: 30, from: 100, to: 70 } },
      // The first analysis' own lifecycle compares with an analysis outside the range and is not counted.
      { type: 'RANGE_ISSUES_REMOVED', tone: 'positive', values: { count: 4, analyses: 2 } },
      { type: 'RANGE_ISSUES_ADDED', tone: 'negative', values: { count: 3, analyses: 2 } },
      { type: 'RANGE_ISSUES_REAPPEARED', tone: 'negative', values: { count: 1, analyses: 2 } },
      { type: 'RANGE_COMPLEXITY_REDUCED', tone: 'positive', values: { from: 2, to: 1.5 } },
    ]);
  });

  it('does not compare values that were produced differently', () => {
    const a = point({});
    const b = point({ analysisId: 'b', number: 2 });
    const c = point({ analysisId: 'c', number: 3, score: 10, methodologyVersion: 3, rulesSignature: 'other', parserSignature: 'other', issues: { ...a.issues, unresolved: 40 }, effort: { remaining: 900, detected: 900 }, files: { ...a.files, averageComplexity: 9 } });
    expect(rangeInsights([a, b, c])?.insights).toEqual([
      { type: 'RANGE_METHODOLOGY_CHANGED', tone: 'neutral', values: { from: 2, to: 3 } },
      { type: 'RANGE_RULES_CHANGED', tone: 'neutral', values: {} },
      { type: 'RANGE_PARSER_CHANGED', tone: 'neutral', values: {} },
    ]);
  });

  it('is derived from the stored analyses of the window', async () => {
    const { tenant, project } = await setup();
    await analyze(tenant, project.id, BASE, daysAgo(20));
    await analyze(tenant, project.id, BASE, daysAgo(10));
    await analyze(tenant, project.id, SIMPLER, daysAgo(1));
    const { range } = await getHistoricalInsights(tenant, project.id, ALL, NOW);
    expect(range).toMatchObject({ first: { number: 1 }, last: { number: 3 }, analyses: 3 });
    const types = range?.insights.map((insight) => insight.type);
    expect(types).toEqual(expect.arrayContaining(['RANGE_SCORE_IMPROVED', 'RANGE_ISSUES_DECREASED', 'RANGE_EFFORT_DECREASED', 'RANGE_ISSUES_REMOVED']));
    expect(range?.insights).toContainEqual({ type: 'RANGE_ISSUES_REMOVED', tone: 'positive', values: { count: 1, analyses: 2 } });
    // A range of two analyses has only the latest comparison.
    expect((await getHistoricalInsights(tenant, project.id, { range: '30d' }, NOW)).range).toMatchObject({ analyses: 3 });
    expect((await getHistoricalInsights(tenant, project.id, { range: 'custom', from: daysAgo(12).toISOString().slice(0, 10), to: daysAgo(0).toISOString().slice(0, 10) }, NOW)).range).toBeNull();
  });
});

