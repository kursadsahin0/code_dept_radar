import { describe, expect, it } from 'vitest';

import { getIssue, listIssueProjects, listOpenIssues } from '@/modules/analysis/queries';
import { getDashboardData, getProjectOverview, PROJECTS_PAGE_SIZE } from '@/modules/dashboard/queries';
import { buildTrend, computeDebtScore, parseRange, resolveRange, stateAsOf, summarizeState, weightedPoints, type AnalysisSnapshot } from '@/modules/dashboard/score';
import { createProject } from '@/modules/projects/service';
import { requireMembership, type TenantContext } from '@/server/authz/context';
import { admin as db } from './admin-db';
import { signUp } from './helpers';

const NOW = new Date('2026-12-07T12:00:00.000Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const input = (name: string) => ({ name, description: undefined, repositoryUrl: undefined });

type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';
type IssueSpec = { severity: Severity; status?: 'OPEN' | 'REOPENED' | 'ACKNOWLEDGED' | 'RESOLVED' | 'WONT_FIX' | 'FALSE_POSITIVE'; fingerprint?: string; category?: 'COMPLEXITY' | 'DUPLICATION' | 'DEAD_CODE' | 'SECURITY'; filePath?: string };

let sequence = 0;

/** Inserts an analysis (and its issues) directly, the way the engine will once it exists. */
async function addAnalysis(
  tenant: TenantContext,
  projectId: string,
  options: { finishedDaysAgo: number; linesOfCode?: number | null; status?: 'COMPLETED' | 'FAILED' | 'QUEUED' | 'PARSING'; issues?: IssueSpec[] },
) {
  const status = options.status ?? 'COMPLETED';
  const finishedAt = daysAgo(options.finishedDaysAgo);
  const number = (await db.analysis.count({ where: { projectId } })) + 1;
  const terminal = status === 'COMPLETED' || status === 'FAILED';
  const analysis = await db.analysis.create({
    data: {
      organizationId: tenant.organizationId,
      projectId,
      number,
      status,
      trigger: 'MANUAL',
      linesOfCode: options.linesOfCode === undefined ? 10_000 : options.linesOfCode,
      queuedAt: new Date(finishedAt.getTime() - 120_000),
      startedAt: status === 'QUEUED' ? null : new Date(finishedAt.getTime() - 90_000),
      finishedAt: terminal ? finishedAt : null,
      // Findings are read only from analyses that were evaluated for debt.
      debtEvaluatedAt: status === 'COMPLETED' ? finishedAt : null,
      durationMs: terminal ? 90_000 : null,
    },
  });
  for (const issue of options.issues ?? []) {
    sequence += 1;
    await db.analysisIssue.create({
      data: {
        organizationId: tenant.organizationId,
        projectId,
        analysisId: analysis.id,
        fingerprint: issue.fingerprint ?? `fp-${sequence}`,
        ruleId: 'complexity/cyclomatic',
        title: `Finding ${sequence}`,
        description: 'Detected by a test analysis.',
        effortMinutes: 30,
        category: issue.category ?? 'DUPLICATION',
        severity: issue.severity,
        status: issue.status ?? 'OPEN',
        filePath: issue.filePath ?? `src/file-${sequence}.ts`,
        startLine: 10,
        createdAt: finishedAt,
      },
    });
  }
  return analysis;
}

const load = (tenant: TenantContext, range: '7d' | '30d' | '90d' | 'all' = '30d', page = 1) => getDashboardData(tenant, { range, page, now: NOW });

describe('technical debt score (pure)', () => {
  it('weights severities and normalizes by lines of code', () => {
    const counts = { critical: 1, high: 2, medium: 3, low: 4, info: 50 };
    expect(weightedPoints(counts)).toBe(10 + 10 + 6 + 4);
    expect(computeDebtScore(0, 5_000)).toBe(100);
    expect(computeDebtScore(100, 10_000)).toBe(50); // 10 points per KLOC
    expect(computeDebtScore(30, 10_000)).toBe(77); // 100 / 1.3
    expect(computeDebtScore(30, 20_000)).toBe(87); // same debt, twice the code
  });

  it('is unavailable without lines of code', () => {
    expect(computeDebtScore(10, null)).toBeNull();
    expect(computeDebtScore(10, 0)).toBeNull();
    expect(summarizeState(new Map()).score).toBeNull();
  });

  it('pools projects instead of averaging their scores', () => {
    const snap = (projectId: string, critical: number, linesOfCode: number): AnalysisSnapshot => ({
      analysisId: projectId,
      projectId,
      finishedAt: daysAgo(1),
      linesOfCode,
      counts: { critical, high: 0, medium: 0, low: 0, info: 0 },
    });
    const state = stateAsOf([snap('small', 1, 1_000), snap('large', 0, 99_000)], NOW);
    // 10 points over 100 KLOC = 0.1 per KLOC → 99, not the average of 50 and 100.
    expect(summarizeState(state).score).toBe(99);
  });

  it('parses ranges and falls back to 30 days', () => {
    expect(parseRange('7d')).toBe('7d');
    expect(parseRange('all')).toBe('all');
    for (const bad of [undefined, '', '1y', ['7d'], 'ALL']) expect(parseRange(bad)).toBe('30d');
    const range = resolveRange('7d', NOW);
    expect([range.start?.toISOString(), range.previousStart?.toISOString()]).toEqual([daysAgo(7).toISOString(), daysAgo(14).toISOString()]);
    expect(resolveRange('all', NOW).start).toBeNull();
  });
});

describe('dashboard empty states', () => {
  it('reports nothing calculated for a new organization', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const data = await load(tenant);
    expect(data.projects).toEqual({ total: 0, analyzed: 0, pending: 0 });
    expect(data.hasCompletedAnalysis).toBe(false);
    expect(data.current.score).toBeNull();
    expect(data.previous).toBeNull();
    expect([data.trend, data.recentAnalyses, data.recentIssues, data.projectPage.rows]).toEqual([[], [], [], []]);
    expect(data.complexity).toMatchObject({ findings: 0, files: 0, topFiles: [] });
  });

  it('counts projects without analyses as pending and never scores them', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    await createProject(tenant, input('Alpha'));
    const data = await load(tenant);
    expect(data.projects).toEqual({ total: 1, analyzed: 0, pending: 1 });
    expect(data.projectPage.rows[0]).toMatchObject({ name: 'Alpha', state: 'NOT_ANALYZED', score: null, openIssues: null, latestAnalysis: null, primaryLanguage: null });
    expect(data.current.score).toBeNull();
  });

  it('does not treat failed or running analyses as results', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const project = await createProject(tenant, input('Alpha'));
    await addAnalysis(tenant, project.id, { finishedDaysAgo: 2, status: 'FAILED', issues: [{ severity: 'CRITICAL' }] });
    await addAnalysis(tenant, project.id, { finishedDaysAgo: 1, status: 'PARSING' });
    const data = await load(tenant);
    expect(data.hasCompletedAnalysis).toBe(false);
    expect(data.projects).toEqual({ total: 1, analyzed: 0, pending: 1 });
    expect(data.current.totalIssues).toBe(0);
    expect(data.projectPage.rows[0]?.state).toBe('RUNNING');
    expect(data.recentAnalyses.map((a) => a.status)).toEqual(['PARSING', 'FAILED']);
  });

  it('leaves the score unavailable when no analysis reported lines of code', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const project = await createProject(tenant, input('Alpha'));
    await addAnalysis(tenant, project.id, { finishedDaysAgo: 1, linesOfCode: null, issues: [{ severity: 'HIGH' }] });
    const data = await load(tenant);
    expect(data.hasCompletedAnalysis).toBe(true);
    expect(data.current).toMatchObject({ score: null, totalIssues: 1, scoredProjects: 0, analyzedProjects: 1 });
    expect(data.trend).toEqual([]);
  });
});

describe('dashboard KPIs', () => {
  it('uses only unresolved issues of the latest completed analysis of each project', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const alpha = await createProject(tenant, input('Alpha'));
    const beta = await createProject(tenant, input('Beta'));
    await createProject(tenant, input('Gamma')); // never analyzed
    // Older analysis of Alpha: must not be counted once a newer one exists.
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 20, issues: [{ severity: 'CRITICAL' }, { severity: 'CRITICAL' }, { severity: 'HIGH' }] });
    await addAnalysis(tenant, alpha.id, {
      finishedDaysAgo: 3,
      issues: [
        { severity: 'CRITICAL' },
        { severity: 'HIGH', status: 'REOPENED' },
        { severity: 'MEDIUM', status: 'ACKNOWLEDGED' },
        { severity: 'CRITICAL', status: 'RESOLVED' },
        { severity: 'HIGH', status: 'WONT_FIX' },
        { severity: 'LOW', status: 'FALSE_POSITIVE' },
      ],
    });
    await addAnalysis(tenant, beta.id, { finishedDaysAgo: 5, linesOfCode: 30_000, issues: [{ severity: 'LOW' }, { severity: 'LOW' }, { severity: 'INFO' }] });

    const data = await load(tenant);
    expect(data.projects).toEqual({ total: 3, analyzed: 2, pending: 1 });
    expect(data.current.counts).toEqual({ critical: 1, high: 1, medium: 1, low: 2, info: 1 });
    expect(data.current.totalIssues).toBe(6);
    // points = 10 + 5 + 2 + 2 = 19 over 40 KLOC → 0.475 per KLOC → 100 / 1.0475 = 95.47
    expect(data.current.score).toBe(95);
    expect(data.current).toMatchObject({ analyzedProjects: 2, scoredProjects: 2, linesOfCode: 40_000 });

    const rows = Object.fromEntries(data.projectPage.rows.map((r) => [r.name, r]));
    expect(rows.Alpha).toMatchObject({ state: 'ANALYZED', openIssues: 3, score: computeDebtScore(17, 10_000) });
    expect(rows.Beta).toMatchObject({ state: 'ANALYZED', openIssues: 3, score: computeDebtScore(2, 30_000) });
    expect(rows.Gamma).toMatchObject({ state: 'NOT_ANALYZED', openIssues: null, score: null });
    expect(rows.Alpha?.latestAnalysis?.number).toBe(2);
  });

  it('compares against the state at the start of the selected range', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const alpha = await createProject(tenant, input('Alpha'));
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 40, issues: [{ severity: 'CRITICAL' }, { severity: 'CRITICAL' }, { severity: 'HIGH' }] }); // 25 pts → 80
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 10, issues: [{ severity: 'CRITICAL' }] }); // 10 pts → 91

    const month = await load(tenant, '30d');
    expect([month.current.score, month.current.totalIssues, month.current.counts.critical]).toEqual([91, 1, 1]);
    expect([month.previous?.score, month.previous?.totalIssues, month.previous?.counts.critical]).toEqual([80, 3, 2]);

    // 7 days ago the newer analysis was already the latest: no change within the range.
    const week = await load(tenant, '7d');
    expect([week.previous?.score, week.previous?.totalIssues]).toEqual([91, 1]);

    // Nothing was analyzed 90 days ago, and "all time" has no previous period.
    expect((await load(tenant, '90d')).previous).toBeNull();
    expect((await load(tenant, 'all')).previous).toBeNull();
  });

  it('excludes archived projects', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const alpha = await createProject(tenant, input('Alpha'));
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 2, issues: [{ severity: 'CRITICAL' }] });
    await db.project.update({ where: { id: alpha.id }, data: { archivedAt: NOW } });
    const data = await load(tenant);
    expect(data.projects.total).toBe(0);
    expect([data.hasCompletedAnalysis, data.current.totalIssues, data.recentAnalyses.length]).toEqual([false, 0, 0]);
  });
});

describe('dashboard date filtering', () => {
  it('limits recent analyses and newly detected issues to the range', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const alpha = await createProject(tenant, input('Alpha'));
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 60, issues: [{ severity: 'HIGH', fingerprint: 'old' }] });
    // The same finding is reported again, plus a new one.
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 3, issues: [{ severity: 'HIGH', fingerprint: 'old' }, { severity: 'LOW', fingerprint: 'new' }] });

    const week = await load(tenant, '7d');
    expect(week.recentAnalyses.map((a) => a.number)).toEqual([2]);
    expect(week.recentAnalyses[0]).toMatchObject({ status: 'COMPLETED', durationMs: 90_000 });
    expect(week.recentIssues).toHaveLength(1); // "old" was first detected 60 days ago

    const all = await load(tenant, 'all');
    expect(all.recentAnalyses.map((a) => a.number)).toEqual([2, 1]);
    expect(all.recentIssues).toHaveLength(2);
    const old = all.recentIssues.find((i) => i.severity === 'HIGH');
    expect(old?.detectedAt.toISOString()).toBe(daysAgo(60).toISOString());
    expect(all.current.totalIssues).toBe(2); // not 3: the re-reported finding counts once
  });

  it('builds the trend from completed analyses with a previous-period series', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const alpha = await createProject(tenant, input('Alpha'));
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 12, issues: [{ severity: 'CRITICAL' }, { severity: 'CRITICAL' }, { severity: 'HIGH' }] }); // 80
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 4, issues: [{ severity: 'CRITICAL' }] }); // 91

    const { trend } = await load(tenant, '7d');
    expect(trend).toHaveLength(8); // daily samples, both ends included
    expect(trend.map((p) => p.score)).toEqual([80, 80, 80, 91, 91, 91, 91, 91]);
    // Previous period = the same days one week earlier: nothing before day 12, then 80.
    expect(trend.map((p) => p.previous)).toEqual([null, null, 80, 80, 80, 80, 80, 80]);
    expect(trend.at(-1)?.date).toBe(NOW.toISOString());

    const all = await load(tenant, 'all');
    expect(all.trend[0]?.score).toBe(80);
    expect(all.trend.at(-1)?.score).toBe(91);
    expect(all.trend.every((p) => p.previous === null)).toBe(true);
    expect(buildTrend([], resolveRange('30d', NOW))).toEqual([]);
  });
});

describe('dashboard aggregations', () => {
  it('aggregates complexity findings by severity and file', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const alpha = await createProject(tenant, input('Alpha'));
    await addAnalysis(tenant, alpha.id, {
      finishedDaysAgo: 1,
      issues: [
        { severity: 'CRITICAL', category: 'COMPLEXITY', filePath: 'src/a.ts' },
        { severity: 'HIGH', category: 'COMPLEXITY', filePath: 'src/a.ts' },
        { severity: 'MEDIUM', category: 'COMPLEXITY', filePath: 'src/b.ts' },
        { severity: 'HIGH', category: 'COMPLEXITY', filePath: 'src/c.ts', status: 'RESOLVED' },
        { severity: 'HIGH', category: 'DUPLICATION', filePath: 'src/a.ts' },
      ],
    });
    const { complexity } = await load(tenant);
    expect(complexity).toMatchObject({ findings: 3, files: 2, bySeverity: { critical: 1, high: 1, medium: 1, low: 0, info: 0 } });
    expect(complexity.topFiles).toEqual([
      { projectName: 'Alpha', filePath: 'src/a.ts', findings: 2 },
      { projectName: 'Alpha', filePath: 'src/b.ts', findings: 1 },
    ]);
  });

  it('paginates the project overview', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    for (let i = 1; i <= PROJECTS_PAGE_SIZE + 2; i += 1) await createProject(tenant, input(`Project ${i}`));
    const first = await load(tenant, '30d', 1);
    expect([first.projectPage.rows.length, first.projectPage.pageCount, first.projectPage.total]).toEqual([PROJECTS_PAGE_SIZE, 2, PROJECTS_PAGE_SIZE + 2]);
    const second = await load(tenant, '30d', 2);
    expect(second.projectPage.rows).toHaveLength(2);
    const names = [...first.projectPage.rows, ...second.projectPage.rows].map((r) => r.name);
    expect(new Set(names).size).toBe(PROJECTS_PAGE_SIZE + 2);
    expect((await load(tenant, '30d', 99)).projectPage.page).toBe(2); // out of range clamps
  });

  it('filters the issue list by severity and project', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const alpha = await createProject(tenant, input('Alpha'));
    const beta = await createProject(tenant, input('Beta'));
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 2, issues: [{ severity: 'CRITICAL' }, { severity: 'LOW' }] });
    await addAnalysis(tenant, beta.id, { finishedDaysAgo: 2, issues: [{ severity: 'CRITICAL' }] });
    expect(await listOpenIssues(tenant)).toHaveLength(3);
    expect(await listOpenIssues(tenant, { severity: 'CRITICAL' })).toHaveLength(2);
    expect(await listOpenIssues(tenant, { projectId: alpha.id })).toHaveLength(2);
    expect(await listOpenIssues(tenant, { severity: 'CRITICAL', projectId: beta.id })).toHaveLength(1);
    expect((await getProjectOverview(tenant, alpha.id)).counts).toMatchObject({ critical: 1, low: 1 });
  });

  it('shows the project analyzed last, with the results of that analysis', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    expect((await load(tenant)).latestProject).toBeNull();
    const alpha = await createProject(tenant, input('Alpha'));
    const beta = await createProject(tenant, input('Beta'));
    const gamma = await createProject(tenant, input('Gamma'));
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 5, issues: [{ severity: 'HIGH' }] });
    const latest = await addAnalysis(tenant, beta.id, {
      finishedDaysAgo: 2,
      issues: [
        { severity: 'CRITICAL', category: 'SECURITY' },
        { severity: 'HIGH', category: 'COMPLEXITY' },
        { severity: 'HIGH', category: 'COMPLEXITY' },
        { severity: 'LOW', category: 'DEAD_CODE', status: 'RESOLVED' },
      ],
    });
    // A failed analysis that ended later is not a result.
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 1, status: 'FAILED' });

    const shown = (await load(tenant)).latestProject;
    expect(shown).toMatchObject({
      project: { id: beta.id, name: 'Beta' },
      analysis: { id: latest.id, number: 1, linesOfCode: 10_000 },
      debtEvaluated: true,
      totalIssues: 3,
      securityIssues: 1,
      effortMinutes: 90,
      counts: { critical: 1, high: 2, medium: 0, low: 0, info: 0 },
      categories: [{ category: 'COMPLEXITY', count: 2 }, { category: 'SECURITY', count: 1 }],
    });
    // Security findings do not lower the score: 2 HIGH × 5 points in 10,000 lines.
    expect(shown?.score).toBe(computeDebtScore(10, 10_000));

    // An archived project is not shown; the next most recent one is.
    await db.project.update({ where: { id: beta.id }, data: { archivedAt: new Date(), status: 'ARCHIVED' } });
    expect((await load(tenant)).latestProject?.project.name).toBe('Alpha');
    await addAnalysis(tenant, gamma.id, { finishedDaysAgo: 0, issues: [] });
    expect((await load(tenant)).latestProject).toMatchObject({ project: { name: 'Gamma' }, totalIssues: 0, categories: [] });

    const other = await signUp('Bob', 'bob@example.com');
    expect((await load(other.tenant)).latestProject).toBeNull();
  });

  it('summarizes open issues per project for the issues page', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    const alpha = await createProject(tenant, input('Alpha'));
    const beta = await createProject(tenant, input('Beta'));
    const gamma = await createProject(tenant, input('Gamma'));
    await addAnalysis(tenant, alpha.id, { finishedDaysAgo: 2, issues: [{ severity: 'CRITICAL' }, { severity: 'LOW' }] });
    await addAnalysis(tenant, beta.id, { finishedDaysAgo: 2, issues: [{ severity: 'HIGH' }, { severity: 'HIGH' }, { severity: 'INFO' }] });
    const rows = await listIssueProjects(tenant);
    expect(rows.map((r) => [r.name, r.open])).toEqual([['Beta', 3], ['Alpha', 2], ['Gamma', 0]]);
    expect(rows[0]?.bySeverity).toMatchObject({ HIGH: 2, INFO: 1, CRITICAL: 0 });
    expect(rows[1]?.analysis).not.toBeNull();
    expect(rows.find((r) => r.id === gamma.id)?.analysis).toBeNull();
    const other = await signUp('Bob', 'bob@example.com');
    expect(await listIssueProjects(other.tenant)).toEqual([]);
  });
});

describe('dashboard organization isolation and authorization', () => {
  it('never mixes figures, lists or details between organizations', async () => {
    const a = await signUp('Ada', 'ada@example.com');
    const b = await signUp('Bob', 'bob@example.com');
    const alpha = await createProject(a.tenant, input('Alpha'));
    const beta = await createProject(b.tenant, input('Beta'));
    await addAnalysis(a.tenant, alpha.id, {
      finishedDaysAgo: 2,
      issues: [{ severity: 'CRITICAL', category: 'COMPLEXITY', fingerprint: 'shared' }, { severity: 'HIGH' }],
    });
    await addAnalysis(b.tenant, beta.id, { finishedDaysAgo: 1, linesOfCode: 1_000, issues: [{ severity: 'LOW', fingerprint: 'shared' }] });

    const dataA = await load(a.tenant);
    const dataB = await load(b.tenant);
    expect([dataA.current.totalIssues, dataA.current.counts.critical, dataA.current.score]).toEqual([2, 1, computeDebtScore(15, 10_000)]);
    expect([dataB.current.totalIssues, dataB.current.counts.critical, dataB.current.score]).toEqual([1, 0, computeDebtScore(1, 1_000)]);
    expect(dataA.projectPage.rows.map((r) => r.name)).toEqual(['Alpha']);
    expect(dataB.projectPage.rows.map((r) => r.name)).toEqual(['Beta']);
    expect(dataA.recentAnalyses.map((r) => r.project.name)).toEqual(['Alpha']);
    expect(dataB.recentIssues.map((i) => i.projectName)).toEqual(['Beta']);
    expect([dataA.complexity.findings, dataB.complexity.findings]).toEqual([1, 0]);
    expect(dataB.trend.every((p) => p.score === null || p.score === dataB.current.score)).toBe(true);

    // Direct access to another organization's records is "not found".
    const issueA = await db.analysisIssue.findFirstOrThrow({ where: { organizationId: a.organization.id } });
    await expect(getIssue(b.tenant, issueA.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await getIssue(a.tenant, issueA.id)).id).toBe(issueA.id);
    expect(await listOpenIssues(b.tenant, { projectId: alpha.id })).toEqual([]);
    expect(await getProjectOverview(b.tenant, alpha.id)).toMatchObject({ latestAnalysis: null, completed: null, score: null });
  });

  it('ignores a forged organization id unless the user is a member', async () => {
    const a = await signUp('Ada', 'ada@example.com');
    const b = await signUp('Bob', 'bob@example.com');
    // The tenant context is only ever built through a membership lookup.
    await expect(requireMembership(db, b.user.id, a.organization.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const own = await requireMembership(db, b.user.id, b.organization.id);
    expect((await load(own)).projects.total).toBe(0);
  });

  it('gives every organization role read access to the dashboard', async () => {
    const { tenant } = await signUp('Ada', 'ada@example.com');
    for (const role of ['OWNER', 'ADMIN', 'MEMBER'] as const) {
      await expect(load({ ...tenant, role })).resolves.toMatchObject({ projects: { total: 0 } });
    }
    // A role outside the permission matrix is refused before any query runs.
    await expect(load({ ...tenant, role: 'GUEST' as never })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
