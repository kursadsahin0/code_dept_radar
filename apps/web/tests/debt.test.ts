import { beforeEach, describe, expect, it } from 'vitest';

import { DEBT_RULES, scoreFromPoints, type DebtReport, type DetectedIssue, type RepositoryMetrics } from '@cdr/analysis-engine';
import { canTransitionIssue, ISSUE_STATUSES, runStatusesLeadingTo } from '@cdr/shared/domain';

import { startAnalysis } from '@/modules/analysis/service';
import { getDashboardData, getProjectOverview } from '@/modules/dashboard/queries';
import { ruleConfigurationSchema } from '@/modules/debt/schemas';
import { getDebtScore, listRuleConfiguration, updateRuleConfiguration } from '@/modules/debt/service';
import { ignoreIssueSchema, issueListSchema, issueStatusSchema } from '@/modules/issues/schemas';
import { acknowledgeIssue, getIssue, ignoreIssue, listIssues, updateIssueStatus } from '@/modules/issues/service';
import { createProject } from '@/modules/projects/service';
import { analysisConfig } from '@/server/analysis/config';
import { carriedStatus, writeDebtResults } from '@/server/analysis/debt';
import { processNextJob } from '@/server/analysis/worker';
import { isSameOrigin } from '@/server/api';
import type { TenantContext } from '@/server/authz/context';
import { can } from '@/server/authz/permissions';
import { admin as db } from './admin-db';
import { setGitHubSourceForTests } from '@/server/github/source';
import { FakeGitHubSource, repositoryArchive, type ArchiveEntry } from './analysis-fixtures';
import { addMember, signUp } from './helpers';

/*
 * Debt detection end to end: the worker reads a repository archive, the engine's rules run on the
 * parsed files, and issues, rule runs, history and the score are stored. Then the issue lifecycle
 * across analyses, the rule configuration and who may do what.
 */

const lines = (count: number, line: (index: number) => string) => Array.from({ length: count }, (_, index) => line(index)).join('\n');
const complex = (name: string, complexity: number) => `export function ${name}(value: number) {\n  let total = value;\n${lines(complexity - 1, () => '  if (total > value) { total += value; }')}\n  return total;\n}\n`;
const FILLER = `${lines(120, (i) => `export const value${i} = '${i}';`)}\n`;
const WIDE = 'export function build(a: string, b: string, c: string, d: string, e: string, f: string, g: string) {\n  return [a, b, c, d, e, f, g];\n}\n';
/** Three findings: a complex function (HIGH), a TODO comment (INFO), a long parameter list (LOW). */
const REPOSITORY: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${complex('route', 18)}${FILLER}` },
  { path: 'src/util.ts', content: WIDE },
];
const WITHOUT_COMPLEX: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${FILLER}` },
  { path: 'src/util.ts', content: WIDE },
];

let source: FakeGitHubSource;
beforeEach(() => {
  source = new FakeGitHubSource();
  setGitHubSourceForTests(source);
});

async function setup() {
  const account = await signUp('Ada', 'ada@example.com');
  const project = await createProject(account.tenant, { name: 'Alpha', repositoryUrl: 'https://github.com/acme/alpha' });
  return { ...account, project };
}

async function analyze(tenant: TenantContext, projectId: string, entries: ArchiveEntry[]): Promise<string> {
  source.archive = repositoryArchive(entries);
  const { id } = await startAnalysis(tenant, projectId);
  expect(await processNextJob('test-worker', { ...analysisConfig(), heartbeatMs: 25 })).toEqual({ analysisId: id, outcome: 'COMPLETED' });
  return id;
}

const issueRows = (analysisId: string) => db.analysisIssue.findMany({ where: { analysisId }, orderBy: [{ filePath: 'asc' }, { startLine: 'asc' }] });
const byRule = async (analysisId: string) => new Map((await issueRows(analysisId)).map((issue) => [issue.ruleId, issue]));
const eventsOf = async (fingerprint: string) => (await db.issueEvent.findMany({ where: { fingerprint }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map((event) => [event.type, event.fromStatus, event.toStatus]);

describe('debt detection in the analysis pipeline', () => {
  it('stores real issues with their evidence, the rules that ran and an explainable score', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);

    const analysis = await db.analysis.findUniqueOrThrow({ where: { id }, include: { debtScore: true, ruleRuns: true } });
    expect(analysis.debtEvaluatedAt).not.toBeNull();
    expect(analysis.ruleRuns.map((run) => run.ruleId).sort()).toEqual(DEBT_RULES.map((rule) => rule.id).sort());
    expect(analysis.ruleRuns.every((run) => run.status === 'COMPLETED')).toBe(true);

    const issues = await issueRows(id);
    expect(issues.map((issue) => [issue.ruleId, issue.filePath, issue.startLine, issue.endLine, issue.symbolName, issue.severity, issue.status, issue.certainty])).toEqual([
      ['maintainability/todo-marker', 'src/app.ts', 1, 1, null, 'INFO', 'OPEN', 'DEFINITE'],
      ['complexity/high-cyclomatic', 'src/app.ts', 2, 22, 'route', 'HIGH', 'OPEN', 'DEFINITE'],
      ['complexity/excessive-parameters', 'src/util.ts', 1, 3, 'build', 'LOW', 'OPEN', 'DEFINITE'],
    ]);
    const complexity = issues[1];
    expect(complexity).toMatchObject({ category: 'COMPLEXITY', ruleVersion: 1, confidence: 'HIGH', confidenceScore: 88, scopeLine: 2, organizationId: tenant.organizationId, projectId: project.id });
    expect(complexity?.evidence).toMatchObject({ value: 18, threshold: 15 });
    expect(complexity?.suggestion).toMatch(/^- /);
    expect(complexity?.effortMinutes).toBeGreaterThanOrEqual(60);
    expect(complexity?.effortMinutes).toBeLessThanOrEqual(240);
    expect(complexity?.fingerprint).toMatch(/^[0-9a-f]{40}$/);
    expect(complexity?.firstDetectedAt).toEqual(analysis.finishedAt);

    // The score follows from the stored issues: Σ weight × confidence ÷ 100, per 1,000 code lines.
    const points = (5 * 88) / 100 + (1 * (issues[2]?.confidenceScore ?? 0)) / 100;
    expect(analysis.debtScore).toMatchObject({ status: 'OK', methodologyVersion: 2, insufficientReason: null, totalIssues: 3, criticalCount: 0, highCount: 1, mediumCount: 0, lowCount: 1, infoCount: 1, linesOfCode: analysis.linesOfCode, affectedFiles: 2, affectedFunctions: 2, confidence: 100 });
    expect(analysis.debtScore?.weightedPoints).toBeCloseTo(points, 2);
    expect(analysis.debtScore?.score).toBe(scoreFromPoints(points, analysis.linesOfCode));
    expect(analysis.healthScore).toBe(analysis.debtScore?.score);
    expect(analysis.debtMinutes).toBe(issues.reduce((sum, issue) => sum + issue.effortMinutes, 0));
    expect(analysis.rating).toBeNull();
    expect(await eventsOf(complexity?.fingerprint ?? '')).toEqual([['DETECTED', null, 'OPEN']]);

    // The dashboard reads the same figures.
    const dashboard = await getDashboardData(tenant, { range: '30d' });
    expect(dashboard).toMatchObject({ hasCompletedAnalysis: true, current: { score: analysis.debtScore?.score, totalIssues: 3, scoredProjects: 1 } });
    expect((await getProjectOverview(tenant, project.id)).score).toBe(analysis.debtScore?.score);
  });

  it('withholds the score when there is too little code, without hiding the issues', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, [{ path: 'src/util.ts', content: `// FIXME: too many arguments\n${WIDE}` }]);

    const analysis = await db.analysis.findUniqueOrThrow({ where: { id }, include: { debtScore: true } });
    expect(analysis.debtScore).toMatchObject({ status: 'INSUFFICIENT_DATA', insufficientReason: 'TOO_FEW_CODE_LINES', score: null, totalIssues: 2, linesOfCode: 3 });
    expect(analysis.healthScore).toBeNull();
    expect(analysis.debtEvaluatedAt).not.toBeNull();
    const score = await getDebtScore(tenant, id);
    expect(score).toMatchObject({ evaluated: true, recorded: { status: 'INSUFFICIENT_DATA', score: null, insufficientMessage: 'The analyzed code is too small for a meaningful score.' }, current: { score: null, totalIssues: 2 } });
    const dashboard = await getDashboardData(tenant, { range: '30d' });
    expect(dashboard.current).toMatchObject({ score: null, totalIssues: 2, analyzedProjects: 1, scoredProjects: 0 });
    expect((await getProjectOverview(tenant, project.id)).score).toBeNull();
  });

  it('lowers the confidence of the score when part of the repository could not be checked', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, [...REPOSITORY, { path: 'src/broken.ts', content: 'export function ( {\n' }, { path: 'tools/job.py', content: `${lines(144, () => 'x = 1')}\n` }]);
    const score = await db.debtScore.findUniqueOrThrow({ where: { analysisId: id } });
    expect(score.status).toBe('OK');
    // 2 of 3 TypeScript files parsed; Python lines were seen but no rule can read them.
    expect(score.confidence).toBeLessThan(67);
    expect(score.confidence).toBeGreaterThan(20);
    expect(await db.analysisIssue.count({ where: { analysisId: id, filePath: { in: ['src/broken.ts', 'tools/job.py'] } } })).toBe(0);
  });

  it('applies the rule configuration of the project', async () => {
    const { tenant, project } = await setup();
    await updateRuleConfiguration(tenant, project.id, { ruleId: 'maintainability/todo-marker', enabled: false });
    await updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/high-cyclomatic', thresholds: { threshold: 20 } });
    await updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/excessive-parameters', severityOverride: 'HIGH' });
    const id = await analyze(tenant, project.id, REPOSITORY);

    expect((await issueRows(id)).map((issue) => [issue.ruleId, issue.severity])).toEqual([['complexity/excessive-parameters', 'HIGH']]);
    const runs = new Map((await db.analysisRuleRun.findMany({ where: { analysisId: id } })).map((run) => [run.ruleId, run.status]));
    expect(runs.get('maintainability/todo-marker')).toBe('DISABLED');
    expect(runs.get('complexity/high-cyclomatic')).toBe('COMPLETED');
  });

  it('has a place in the status flow between metrics and saving', () => {
    expect(runStatusesLeadingTo('DETECTING_DEBT')).toEqual(['COLLECTING_METRICS']);
    expect(runStatusesLeadingTo('PERSISTING')).toEqual(['DETECTING_DEBT']);
  });
});

describe('issue lifecycle', () => {
  it('lets a user acknowledge, ignore, resolve and reopen an issue, and records each change', async () => {
    const { tenant, project, user } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const issues = await byRule(id);
    const complexity = issues.get('complexity/high-cyclomatic')!;
    const todo = issues.get('maintainability/todo-marker')!;
    const parameters = issues.get('complexity/excessive-parameters')!;

    expect(await acknowledgeIssue(tenant, complexity.id, 'Planned for the next sprint')).toMatchObject({ status: 'ACKNOWLEDGED', changed: true });
    expect(await ignoreIssue(tenant, todo.id)).toMatchObject({ status: 'WONT_FIX' });
    expect(await ignoreIssue(tenant, parameters.id, { reason: 'FALSE_POSITIVE', note: 'Generated signature' })).toMatchObject({ status: 'FALSE_POSITIVE' });
    expect(await db.analysisIssue.findUniqueOrThrow({ where: { id: complexity.id } })).toMatchObject({ status: 'ACKNOWLEDGED', statusChangedById: user.id, statusNote: 'Planned for the next sprint' });

    expect(await updateIssueStatus(tenant, complexity.id, { status: 'RESOLVED' })).toMatchObject({ status: 'RESOLVED', changed: true });
    // Setting the status it already has changes nothing and records nothing.
    expect(await updateIssueStatus(tenant, complexity.id, { status: 'RESOLVED' })).toMatchObject({ changed: false });
    // A closed issue can only be reopened.
    await expect(updateIssueStatus(tenant, complexity.id, { status: 'ACKNOWLEDGED' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(updateIssueStatus(tenant, todo.id, { status: 'RESOLVED' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await updateIssueStatus(tenant, complexity.id, { status: 'OPEN' })).toMatchObject({ status: 'OPEN' });

    expect(await eventsOf(complexity.fingerprint)).toEqual([
      ['DETECTED', null, 'OPEN'],
      ['STATUS_CHANGED', 'OPEN', 'ACKNOWLEDGED'],
      ['STATUS_CHANGED', 'ACKNOWLEDGED', 'RESOLVED'],
      ['STATUS_CHANGED', 'RESOLVED', 'OPEN'],
    ]);
    const detail = await getIssue(tenant, complexity.id);
    expect(detail).toMatchObject({ status: 'OPEN', current: true, symbolName: 'route', rule: { id: 'complexity/high-cyclomatic', name: 'High cyclomatic complexity', certainty: 'DEFINITE' }, project: { id: project.id } });
    expect(detail.history).toHaveLength(4);
    expect(detail.history[0]).toMatchObject({ type: 'STATUS_CHANGED', toStatus: 'OPEN', actor: { id: user.id } });
    expect(detail.remediation).toContain('- ');
    expect(detail.estimatedEffortMinutes).toBeGreaterThan(0);

    // Ignored and resolved issues no longer count as debt.
    const score = await getDebtScore(tenant, id);
    expect(score.recorded).toMatchObject({ totalIssues: 3 });
    expect(score.current).toMatchObject({ totalIssues: 1, counts: { high: 1, low: 0, info: 0 } });
    expect((await getDashboardData(tenant, { range: '30d' })).current.totalIssues).toBe(1);
  });

  it('only allows the documented status changes, and REOPENED only by the engine', () => {
    for (const from of ISSUE_STATUSES) expect(canTransitionIssue(from, 'REOPENED')).toBe(false);
    expect(ISSUE_STATUSES.filter((to) => canTransitionIssue('OPEN', to))).toEqual(['ACKNOWLEDGED', 'RESOLVED', 'WONT_FIX', 'FALSE_POSITIVE']);
    expect(ISSUE_STATUSES.filter((to) => canTransitionIssue('REOPENED', to))).toEqual(['ACKNOWLEDGED', 'RESOLVED', 'WONT_FIX', 'FALSE_POSITIVE']);
    for (const closed of ['RESOLVED', 'WONT_FIX', 'FALSE_POSITIVE'] as const) expect(ISSUE_STATUSES.filter((to) => canTransitionIssue(closed, to))).toEqual(['OPEN']);
    expect(issueStatusSchema.safeParse({ status: 'REOPENED' }).success).toBe(false);
    expect(issueStatusSchema.safeParse({ status: 'DELETED' }).success).toBe(false);
    expect(issueStatusSchema.safeParse({ status: 'RESOLVED', note: 'x'.repeat(501) }).success).toBe(false);
    expect(ignoreIssueSchema.parse({})).toEqual({ reason: 'WONT_FIX' });
    expect(ignoreIssueSchema.safeParse({ reason: 'RESOLVED' }).success).toBe(false);
  });

  it('carries decisions to the next analysis and never reopens what a user closed', async () => {
    const { tenant, project, user } = await setup();
    const first = await analyze(tenant, project.id, REPOSITORY);
    const before = await byRule(first);
    await acknowledgeIssue(tenant, before.get('complexity/high-cyclomatic')!.id, 'Known');
    await ignoreIssue(tenant, before.get('maintainability/todo-marker')!.id);
    await updateIssueStatus(tenant, before.get('complexity/excessive-parameters')!.id, { status: 'RESOLVED' });

    // The same code again — with the complex function moved down, which changes its lines but not its identity.
    const moved = [{ path: 'src/app.ts', content: `// TODO: split this module\n\n\n${complex('route', 18)}${FILLER}` }, REPOSITORY[1]!];
    const second = await analyze(tenant, project.id, moved);
    const after = await byRule(second);
    expect([...after.values()].map((issue) => [issue.ruleId, issue.status]).sort()).toEqual([
      ['complexity/excessive-parameters', 'RESOLVED'],
      ['complexity/high-cyclomatic', 'ACKNOWLEDGED'],
      ['maintainability/todo-marker', 'WONT_FIX'],
    ]);
    const carried = after.get('complexity/high-cyclomatic')!;
    expect(carried).toMatchObject({ fingerprint: before.get('complexity/high-cyclomatic')!.fingerprint, startLine: 4, statusChangedById: user.id, statusNote: 'Known' });
    expect(carried.firstDetectedAt).toEqual(before.get('complexity/high-cyclomatic')!.firstDetectedAt);
    expect(carried.id).not.toBe(before.get('complexity/high-cyclomatic')!.id);
    // Nothing happened to these findings in the second analysis: no new history.
    expect(await db.issueEvent.count({ where: { analysisId: second } })).toBe(0);
    // The score of the second analysis counts the acknowledged issue only.
    expect(await db.debtScore.findUniqueOrThrow({ where: { analysisId: second } })).toMatchObject({ totalIssues: 1, highCount: 1, lowCount: 0, infoCount: 0 });

    // Issues of the older analysis are history: they can be read, not changed.
    expect(await getIssue(tenant, before.get('complexity/high-cyclomatic')!.id)).toMatchObject({ current: false, status: 'ACKNOWLEDGED' });
    await expect(updateIssueStatus(tenant, before.get('complexity/high-cyclomatic')!.id, { status: 'RESOLVED' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await updateIssueStatus(tenant, carried.id, { status: 'RESOLVED' })).toMatchObject({ changed: true });
  });

  it('keeps the history of an issue that disappears and links it when it comes back', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, REPOSITORY);
    const original = (await byRule(first)).get('complexity/high-cyclomatic')!;
    const todo = (await byRule(first)).get('maintainability/todo-marker')!;
    await ignoreIssue(tenant, todo.id);

    // The complex function and the TODO are gone.
    const second = await analyze(tenant, project.id, [{ path: 'src/app.ts', content: FILLER }, REPOSITORY[1]!]);
    expect((await issueRows(second)).map((issue) => issue.ruleId)).toEqual(['complexity/excessive-parameters']);
    expect(await eventsOf(original.fingerprint)).toEqual([
      ['DETECTED', null, 'OPEN'],
      ['DISAPPEARED', 'OPEN', null],
    ]);
    // Its row stays with the analysis that found it.
    expect(await db.analysisIssue.findUnique({ where: { id: original.id } })).toMatchObject({ status: 'OPEN', analysisId: first });

    // Both are back: the open one is flagged as reopened, the ignored one stays ignored.
    const third = await analyze(tenant, project.id, REPOSITORY);
    const back = await byRule(third);
    expect(back.get('complexity/high-cyclomatic')).toMatchObject({ status: 'REOPENED', fingerprint: original.fingerprint, statusChangedById: null });
    expect(back.get('complexity/high-cyclomatic')?.firstDetectedAt).toEqual(original.firstDetectedAt);
    expect(back.get('maintainability/todo-marker')).toMatchObject({ status: 'WONT_FIX' });
    expect(await eventsOf(original.fingerprint)).toEqual([
      ['DETECTED', null, 'OPEN'],
      ['DISAPPEARED', 'OPEN', null],
      ['REAPPEARED', 'OPEN', 'REOPENED'],
    ]);
    expect((await eventsOf(todo.fingerprint)).at(-1)).toEqual(['REAPPEARED', 'WONT_FIX', 'WONT_FIX']);
    expect((await getIssue(tenant, back.get('complexity/high-cyclomatic')!.id)).history.map((event) => [event.type, event.analysis?.id])).toEqual([
      ['REAPPEARED', third],
      ['DISAPPEARED', second],
      ['DETECTED', first],
    ]);
    // A reopened issue counts as debt again and can be handled like an open one.
    expect(await db.debtScore.findUniqueOrThrow({ where: { analysisId: third } })).toMatchObject({ totalIssues: 2, highCount: 1 });
    expect(await acknowledgeIssue(tenant, back.get('complexity/high-cyclomatic')!.id)).toMatchObject({ status: 'ACKNOWLEDGED' });

    // Without the complex function the next analysis finds nothing of it — and does not fail.
    await analyze(tenant, project.id, WITHOUT_COMPLEX);
    expect((await eventsOf(original.fingerprint)).at(-1)).toEqual(['DISAPPEARED', 'ACKNOWLEDGED', null]);
  });

  it('decides the starting status of a detected issue from its history', () => {
    expect(carriedStatus(undefined, false)).toEqual({ status: 'OPEN', event: 'DETECTED' });
    for (const status of ISSUE_STATUSES) expect(carriedStatus({ status }, true)).toEqual({ status, event: null });
    for (const status of ['OPEN', 'ACKNOWLEDGED', 'REOPENED'] as const) expect(carriedStatus({ status }, false)).toEqual({ status: 'REOPENED', event: 'REAPPEARED' });
    for (const status of ['RESOLVED', 'WONT_FIX', 'FALSE_POSITIVE'] as const) expect(carriedStatus({ status }, false)).toEqual({ status, event: 'REAPPEARED' });
  });

  it('stores a fingerprint once per analysis, even if it is reported twice', async () => {
    const { tenant, project } = await setup();
    const analysis = await db.analysis.create({ data: { organizationId: tenant.organizationId, projectId: project.id, number: 1, status: 'PERSISTING', trigger: 'MANUAL' } });
    const issue: DetectedIssue = { ruleId: 'complexity/high-cyclomatic', ruleVersion: 1, category: 'COMPLEXITY', certainty: 'DEFINITE', title: 'First', description: 'd', filePath: 'a.ts', language: 'typescript', startLine: 1, endLine: 9, symbol: 'f', scopeLine: 1, severity: 'HIGH', confidence: 90, evidence: { value: 16 }, remediation: '- r', effortMinutes: 60, fingerprint: 'f'.repeat(40) };
    const report: DebtReport = { issues: [issue, { ...issue, title: 'Second', startLine: 20 }], rules: [{ ruleId: issue.ruleId, ruleVersion: 1, status: 'COMPLETED', issues: 2, suppressed: 0, dropped: 0, errorMessage: null, thresholds: {}, severityOverride: null }] };
    const metrics = { totalFiles: 1, analyzedFiles: 1, skippedFiles: 0, failedFiles: 0, codeLines: 1_000, languages: [{ language: 'typescript', files: 1, totalLines: 1_100, codeLines: 1_000, percentage: 100, parsed: true }] } as unknown as RepositoryMetrics;

    const fields = await db.$transaction((tx) => writeDebtResults(tx, { analysisId: analysis.id, organizationId: tenant.organizationId, projectId: project.id, report, metrics, at: new Date() }));
    expect((await issueRows(analysis.id)).map((row) => row.title)).toEqual(['First']);
    // 4.5 points in 1,000 lines → 100 / 1.45
    expect(fields).toMatchObject({ healthScore: 69, debtMinutes: 60 });
    expect(await db.debtScore.findUniqueOrThrow({ where: { analysisId: analysis.id } })).toMatchObject({ totalIssues: 1, score: 69 });
  });
});

describe('listing issues', () => {
  it('pages and filters the issues of an analysis', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);

    const all = await listIssues(tenant, id);
    expect(all).toMatchObject({ total: 3, page: 1, pageCount: 1, analysis: { id, number: 1, debtEvaluated: true } });
    // Most severe first.
    expect(all.items.map((issue) => issue.severity)).toEqual(['HIGH', 'LOW', 'INFO']);
    expect(all.items[0]).toMatchObject({ ruleId: 'complexity/high-cyclomatic', symbolName: 'route', confidenceScore: 88, status: 'OPEN' });

    expect((await listIssues(tenant, id, { severity: ['HIGH', 'LOW'] })).total).toBe(2);
    expect((await listIssues(tenant, id, { severity: 'INFO' })).items.map((issue) => issue.ruleId)).toEqual(['maintainability/todo-marker']);
    expect((await listIssues(tenant, id, { category: 'EXCESSIVE_PARAMETERS' })).total).toBe(1);
    expect((await listIssues(tenant, id, { ruleId: 'complexity/high-cyclomatic' })).total).toBe(1);
    expect((await listIssues(tenant, id, { path: 'UTIL' })).items.map((issue) => issue.filePath)).toEqual(['src/util.ts']);
    expect((await listIssues(tenant, id, { status: 'RESOLVED' })).total).toBe(0);
    // Security findings or maintainability debt, alone or together with a category.
    await db.analysisIssue.updateMany({ where: { analysisId: id, ruleId: 'maintainability/todo-marker' }, data: { category: 'SECURITY' } });
    expect((await listIssues(tenant, id, { kind: 'security' })).items.map((issue) => issue.category)).toEqual(['SECURITY']);
    expect((await listIssues(tenant, id, { kind: 'debt' })).total).toBe(2);
    expect((await listIssues(tenant, id, { kind: 'security', category: 'EXCESSIVE_PARAMETERS' })).total).toBe(0);
    expect((await listIssues(tenant, id, { kind: 'debt', category: ['EXCESSIVE_PARAMETERS', 'SECURITY'] })).total).toBe(1);
    expect(issueListSchema.safeParse({ kind: 'all' }).success).toBe(false);
    expect(await listIssues(tenant, id, { pageSize: 2, page: 9 })).toMatchObject({ page: 2, pageCount: 2, total: 3, items: [{ severity: 'INFO' }] });

    // Unknown filter values are refused, not ignored; page sizes are bounded.
    expect(issueListSchema.safeParse({ severity: 'URGENT' }).success).toBe(false);
    expect(issueListSchema.safeParse({ status: ["OPEN'; DROP TABLE analysis_issues;--"] }).success).toBe(false);
    expect(issueListSchema.safeParse({ pageSize: 10_000 }).success).toBe(false);
    expect(issueListSchema.safeParse({ page: 0 }).success).toBe(false);
    await expect(listIssues(tenant, id, { severity: 'URGENT' as never })).rejects.toThrow();
  });
});

describe('rule configuration', () => {
  it('lists every rule with its defaults and stores only what a project overrides', async () => {
    const { tenant, project } = await setup();
    const rules = await listRuleConfiguration(tenant, project.id);
    expect(rules.map((rule) => rule.id)).toEqual(DEBT_RULES.map((rule) => rule.id));
    expect(rules.every((rule) => rule.enabled && !rule.customized && rule.severityOverride === null)).toBe(true);
    const complexity = rules.find((rule) => rule.id === 'complexity/high-cyclomatic');
    expect(complexity?.thresholds.map((threshold) => [threshold.key, threshold.value, threshold.default])).toEqual([
      ['threshold', 15, 15],
      ['critical', 25, 25],
    ]);
    expect(rules.find((rule) => rule.id === 'maintainability/long-function')?.thresholds.map((t) => [t.key, t.default])).toEqual([['threshold', 50], ['veryLong', 100]]);
    expect(rules.find((rule) => rule.id === 'complexity/deep-nesting')?.thresholds[0]).toMatchObject({ default: 4 });
    expect(rules.find((rule) => rule.id === 'complexity/excessive-parameters')?.thresholds[0]).toMatchObject({ default: 5 });
    expect(rules.find((rule) => rule.id === 'maintainability/large-file')?.thresholds.map((t) => [t.key, t.default])).toEqual([['threshold', 500], ['veryLarge', 1000]]);

    expect(await updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/high-cyclomatic', thresholds: { threshold: 10 }, severityOverride: 'MEDIUM' })).toMatchObject({ customized: true, severityOverride: 'MEDIUM', thresholds: [{ key: 'threshold', value: 10 }, { key: 'critical', value: 25 }] });
    expect(await updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/high-cyclomatic', enabled: false })).toMatchObject({ enabled: false, severityOverride: 'MEDIUM', thresholds: [{ value: 10 }, { value: 25 }] });
    expect(await db.debtRuleConfiguration.findMany()).toMatchObject([{ ruleId: 'complexity/high-cyclomatic', organizationId: tenant.organizationId, projectId: project.id, enabled: false, thresholds: { threshold: 10 }, severityOverride: 'MEDIUM' }]);

    // Back to the defaults: nothing is left to store.
    expect(await updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/high-cyclomatic', enabled: true, thresholds: null, severityOverride: null })).toMatchObject({ customized: false, enabled: true });
    expect(await db.debtRuleConfiguration.count()).toBe(0);
  });

  it('rejects unknown rules, unknown thresholds and values out of range', async () => {
    const { tenant, project } = await setup();
    await expect(updateRuleConfiguration(tenant, project.id, { ruleId: 'security/no-such-rule', enabled: false })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/high-cyclomatic', thresholds: { limit: 10 } })).rejects.toMatchObject({ code: 'INVALID', field: 'thresholds' });
    await expect(updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/high-cyclomatic', thresholds: { threshold: 1 } })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/high-cyclomatic', thresholds: { threshold: 1_000_000 } })).rejects.toMatchObject({ code: 'INVALID' });
    expect(ruleConfigurationSchema.safeParse({ ruleId: 'complexity/high-cyclomatic', thresholds: { threshold: 10.5 } }).success).toBe(false);
    expect(ruleConfigurationSchema.safeParse({ ruleId: 'complexity/high-cyclomatic', thresholds: { threshold: '10' } }).success).toBe(false);
    expect(ruleConfigurationSchema.safeParse({ ruleId: 'complexity/high-cyclomatic', severityOverride: 'BLOCKER' }).success).toBe(false);
    expect(ruleConfigurationSchema.safeParse({ enabled: false }).success).toBe(false);
    expect(await db.debtRuleConfiguration.count()).toBe(0);
  });
});

describe('isolation and authorization', () => {
  it('answers NOT_FOUND for issues, scores and rules of another organization', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const issue = (await issueRows(id))[0]!;
    const stranger = (await signUp('Bob', 'bob@example.com')).tenant;

    await expect(listIssues(stranger, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(getIssue(stranger, issue.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(updateIssueStatus(stranger, issue.id, { status: 'RESOLVED' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(acknowledgeIssue(stranger, issue.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(ignoreIssue(stranger, issue.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(getDebtScore(stranger, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(listRuleConfiguration(stranger, project.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(updateRuleConfiguration(stranger, project.id, { ruleId: 'complexity/high-cyclomatic', enabled: false })).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Nothing was changed, and nothing of it shows up in the other organization.
    expect(await db.analysisIssue.findUniqueOrThrow({ where: { id: issue.id } })).toMatchObject({ status: 'OPEN', statusChangedById: null });
    expect(await db.debtRuleConfiguration.count()).toBe(0);
    expect(await db.issueEvent.count({ where: { type: 'STATUS_CHANGED' } })).toBe(0);
    expect((await getDashboardData(stranger, { range: '30d' })).current).toMatchObject({ score: null, totalIssues: 0 });
  });

  it('keeps the rule configuration and history of two organizations apart', async () => {
    const a = await setup();
    const b = await signUp('Bob', 'bob@example.com');
    const beta = await createProject(b.tenant, { name: 'Beta', repositoryUrl: 'https://github.com/acme/beta' });
    await updateRuleConfiguration(a.tenant, a.project.id, { ruleId: 'maintainability/todo-marker', enabled: false });

    const first = await analyze(a.tenant, a.project.id, REPOSITORY);
    const second = await analyze(b.tenant, beta.id, REPOSITORY);
    expect(await db.analysisIssue.count({ where: { analysisId: first } })).toBe(2);
    // The other organization runs with the defaults, and the same code there is a first detection.
    expect(await db.analysisIssue.count({ where: { analysisId: second } })).toBe(3);
    expect(await db.issueEvent.count({ where: { organizationId: b.tenant.organizationId, type: 'DETECTED' } })).toBe(3);
    expect((await listRuleConfiguration(b.tenant, beta.id)).every((rule) => rule.enabled)).toBe(true);
    // The same code in two projects has the same fingerprints; statuses never cross over.
    const shared = (await byRule(first)).get('complexity/high-cyclomatic')!;
    const other = (await byRule(second)).get('complexity/high-cyclomatic')!;
    expect(other.fingerprint).toBe(shared.fingerprint);
    await updateIssueStatus(a.tenant, shared.id, { status: 'WONT_FIX' });
    expect(await db.analysisIssue.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({ status: 'OPEN' });
    expect((await getIssue(b.tenant, other.id)).history.map((event) => event.type)).toEqual(['DETECTED']);
  });

  it('lets members triage issues but only owners and admins change the rules', async () => {
    const { tenant, project, organization } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const issue = (await issueRows(id))[0]!;
    const colleague = await signUp('Bob', 'bob@example.com');
    const member = (await addMember(organization.id, colleague.user.id, 'MEMBER')).tenant;
    const admin: TenantContext = { ...tenant, role: 'ADMIN' };

    expect(await acknowledgeIssue(member, issue.id)).toMatchObject({ status: 'ACKNOWLEDGED' });
    expect((await listRuleConfiguration(member, project.id)).length).toBe(DEBT_RULES.length);
    expect((await getDebtScore(member, id)).evaluated).toBe(true);
    await expect(updateRuleConfiguration(member, project.id, { ruleId: 'maintainability/todo-marker', enabled: false })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await db.debtRuleConfiguration.count()).toBe(0);
    expect(await updateRuleConfiguration(admin, project.id, { ruleId: 'maintainability/todo-marker', enabled: false })).toMatchObject({ enabled: false });

    expect([can('MEMBER', 'debt-rules:manage'), can('ADMIN', 'debt-rules:manage'), can('OWNER', 'debt-rules:manage')]).toEqual([false, true, true]);
    expect([can('MEMBER', 'issue:triage'), can('ADMIN', 'issue:triage'), can('OWNER', 'issue:triage')]).toEqual([true, true, true]);
    // A role outside the matrix is refused before any query.
    const outsider = { ...tenant, role: 'VIEWER' } as unknown as TenantContext;
    await expect(listIssues(outsider, id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(getIssue(outsider, issue.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(updateIssueStatus(outsider, issue.id, { status: 'RESOLVED' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(getDebtScore(outsider, id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('accepts state-changing API requests from the application origin only', () => {
    const allowed = ['https://app.example.com', 'http://localhost:3000'];
    expect(isSameOrigin('https://app.example.com', allowed)).toBe(true);
    expect(isSameOrigin('http://localhost:3000', allowed)).toBe(true);
    expect(isSameOrigin(null, allowed)).toBe(false);
    expect(isSameOrigin('', allowed)).toBe(false);
    expect(isSameOrigin('null', allowed)).toBe(false);
    expect(isSameOrigin('https://evil.example.com', allowed)).toBe(false);
    expect(isSameOrigin('https://app.example.com.evil.test', allowed)).toBe(false);
    expect(isSameOrigin('http://app.example.com', allowed)).toBe(false);
    expect(isSameOrigin('https://app.example.com:8443', allowed)).toBe(false);
  });

  it('reports an analysis without debt results as not evaluated', async () => {
    const { tenant, project } = await setup();
    const { id } = await startAnalysis(tenant, project.id);
    expect(await getDebtScore(tenant, id)).toMatchObject({ evaluated: false, recorded: null, current: null, rules: [] });
    expect(await listIssues(tenant, id)).toMatchObject({ total: 0, items: [], analysis: { debtEvaluated: false } });
  });
});
