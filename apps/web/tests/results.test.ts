import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { highlightLines, MAX_HIGHLIGHT_LINE_LENGTH } from '@cdr/analysis-engine';

import { CodeViewer, type IssueCodeData } from '@/components/results/code-viewer';
import { TooltipProvider } from '@/components/ui/tooltip';
import { githubBlobUrl, parseRepositoryFullName, repositoryPathSegments } from '@/lib/github-url';
import { I18nProvider } from '@/lib/i18n/client';
import { tr } from '@/lib/i18n/tr';
import { compareAnalyses, compareRuleRuns } from '@/modules/analysis/compare';
import { getAnalysisOverview, getHotspots, getIssueDistributions } from '@/modules/analysis/results';
import { getAnalysis, isActiveStatus, isRetryableStatus, startAnalysis } from '@/modules/analysis/service';
import { listRuleConfiguration, updateRuleConfiguration } from '@/modules/debt/service';
import { CODE_CONTEXT_LINES, CODE_UNAVAILABLE_MESSAGE, getIssueCode, MAX_CODE_FILE_BYTES, MAX_CODE_LINES } from '@/modules/issues/code';
import { getIssue, getIssueHistory, listIssues, updateIssueStatus } from '@/modules/issues/service';
import { createProject } from '@/modules/projects/service';
import { analysisConfig } from '@/server/analysis/config';
import { processNextJob } from '@/server/analysis/worker';
import type { TenantContext } from '@/server/authz/context';
import { admin as db } from './admin-db';
import { setGitHubSourceForTests } from '@/server/github/source';
import { GitHubError } from '@/server/github/types';
import { COMMIT_SHA, FakeGitHubSource, repositoryArchive, type ArchiveEntry } from './analysis-fixtures';
import { addMember, signUp } from './helpers';

/*
 * Analysis results (P09): the read models of the results page, the issue explorer's filters,
 * search, sorting and paging, the issue detail with its code, the comparison of two analyses and
 * who may see what. Everything runs on analyses the real worker and engine produced.
 */

const lines = (count: number, line: (index: number) => string) => Array.from({ length: count }, (_, index) => line(index)).join('\n');
const complex = (name: string, complexity: number) => `export function ${name}(value: number) {\n  let total = value;\n${lines(complexity - 1, () => '  if (total > value) { total += value; }')}\n  return total;\n}\n`;
const FILLER = `${lines(120, (i) => `export const value${i} = '${i}';`)}\n`;
const WIDE = 'export function build(a: string, b: string, c: string, d: string, e: string, f: string, g: string) {\n  return [a, b, c, d, e, f, g];\n}\n';
const MARKUP = `const banner = '<img src=x onerror=alert(1)><script>alert(2)</script>';\n// TODO: remove the banner\nexport default banner;\n`;

/** complexity (HIGH) + TODO in app.ts, long parameter list in util.ts, TODO in a JavaScript file. */
const REPOSITORY: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${complex('route', 18)}${FILLER}` },
  { path: 'src/util.ts', content: WIDE },
  { path: 'web/view.js', content: MARKUP },
];
/** The complex function got worse, util.ts is gone, and a new file has a TODO. */
const CHANGED: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${complex('route', 30)}${FILLER}` },
  { path: 'web/view.js', content: MARKUP },
  { path: 'src/extra.ts', content: '// TODO: write this\nexport const extra = true;\n' },
];

let source: FakeGitHubSource;
beforeEach(() => {
  source = new FakeGitHubSource();
  setGitHubSourceForTests(source);
});

async function setup(email = 'ada@example.com', name = 'Ada') {
  const account = await signUp(name, email);
  const project = await createProject(account.tenant, { name: 'Alpha', repositoryUrl: 'https://github.com/acme/alpha' });
  return { ...account, project };
}

async function analyze(tenant: TenantContext, projectId: string, entries: ArchiveEntry[]): Promise<string> {
  source.archive = repositoryArchive(entries);
  source.files = Object.fromEntries(entries.map((entry) => [entry.path, entry.content ?? '']));
  const { id } = await startAnalysis(tenant, projectId);
  expect(await processNextJob('test-worker', { ...analysisConfig(), heartbeatMs: 25 })).toEqual({ analysisId: id, outcome: 'COMPLETED' });
  return id;
}

/** The code viewer as the browser receives it from the server render. */
function view(code: IssueCodeData) {
  const viewer = createElement(CodeViewer, { code, state: 'ready', onRetry: () => undefined });
  // The providers declare `children` as a required prop, so it is passed as one (this file has no JSX).
  // eslint-disable-next-line react/no-children-prop
  return createElement(I18nProvider, { locale: 'en' as const, children: createElement(TooltipProvider, { children: viewer }) });
}

const issueOf = (analysisId: string, ruleId: string, filePath?: string) => db.analysisIssue.findFirstOrThrow({ where: { analysisId, ruleId, ...(filePath ? { filePath } : {}) } });
const fileCalls = () => source.calls.filter((call) => call.method === 'getFileContent');
const rejection = (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => (error as { code?: string }).code ?? (error instanceof z.ZodError ? 'ZOD' : 'OTHER'));

describe('analysis overview', () => {
  it('summarizes a completed analysis from its own rows and separates statuses from the open count', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const rows = await db.analysisIssue.findMany({ where: { analysisId: id } });
    expect(rows.length).toBeGreaterThanOrEqual(4);

    const overview = await getAnalysisOverview(tenant, id);
    expect(overview).toMatchObject({ evaluated: true, status: 'COMPLETED', files: { analyzed: 3, skipped: 0, failed: 0, total: 3 } });
    expect(overview.statuses).toEqual({ open: rows.length, acknowledged: 0, resolved: 0, ignored: 0, unresolved: rows.length, detected: rows.length });
    expect(overview.score.recorded).toMatchObject({ status: 'OK', totalIssues: rows.length });
    expect(overview.score.current?.score).toBe(overview.score.recorded?.score);
    expect(overview.facets.rules.reduce((sum, rule) => sum + rule.issues, 0)).toBe(rows.length);
    expect(overview.facets.kinds).toEqual({ debt: rows.filter((row) => row.category !== 'SECURITY').length, security: rows.filter((row) => row.category === 'SECURITY').length });
    expect(overview.facets.languages.map((entry) => entry.language).sort()).toEqual(['javascript', 'typescript']);

    // Resolving and ignoring issues moves them out of the open count; the recorded score stays.
    const complexity = await issueOf(id, 'complexity/high-cyclomatic');
    const marker = await issueOf(id, 'maintainability/todo-marker', 'web/view.js');
    await updateIssueStatus(tenant, complexity.id, { status: 'RESOLVED' });
    await updateIssueStatus(tenant, marker.id, { status: 'FALSE_POSITIVE' });
    const after = await getAnalysisOverview(tenant, id);
    expect(after.statuses).toEqual({ open: rows.length - 2, acknowledged: 0, resolved: 1, ignored: 1, unresolved: rows.length - 2, detected: rows.length });
    expect(after.score.recorded?.score).toBe(overview.score.recorded?.score);
    expect(after.score.current?.score ?? 0).toBeGreaterThan(overview.score.recorded?.score ?? 100);
    expect(after.score.current?.totalIssues).toBe(rows.length - 2);

    const distributions = await getIssueDistributions(tenant, id);
    expect(distributions.total).toBe(rows.length - 2);
    expect(distributions.severity.map((row) => row.severity)).toEqual(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO']);
    expect(distributions.severity.find((row) => row.severity === 'HIGH')?.issues).toBe(rows.filter((row) => row.severity === 'HIGH').length - 1);
    expect(distributions.category.reduce((sum, row) => sum + row.issues, 0)).toBe(rows.length - 2);
    expect(distributions.language.find((row) => row.language === 'javascript')).toBeUndefined();
  });

  it('reports file hotspots from unresolved issues and complexity hotspots from parser measurements', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const rows = await db.analysisIssue.findMany({ where: { analysisId: id } });
    const hotspots = await getHotspots(tenant, id);

    const perFile = new Map<string, number>();
    for (const row of rows) perFile.set(row.filePath, (perFile.get(row.filePath) ?? 0) + 1);
    expect(hotspots.files.map((file) => [file.filePath, file.issues])).toEqual([...perFile].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));
    expect(hotspots.files[0]).toMatchObject({ filePath: 'src/app.ts' });
    expect(Object.values(hotspots.files[0]?.bySeverity ?? {}).reduce((sum, count) => sum + count, 0)).toBe(perFile.get('src/app.ts'));
    expect(hotspots.functions[0]).toMatchObject({ filePath: 'src/app.ts', name: 'route', complexity: 18, line: 2 });
    expect(hotspots.functions.map((fn) => fn.complexity)).toEqual([...hotspots.functions.map((fn) => fn.complexity)].sort((a, b) => b - a));
  });

  it('says "insufficient data" instead of inventing a score for a tiny repository', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, [{ path: 'src/a.ts', content: '// TODO: later\nexport const a = 1;\n' }]);
    const overview = await getAnalysisOverview(tenant, id);
    expect(overview.score.recorded).toMatchObject({ status: 'INSUFFICIENT_DATA', score: null });
    expect(overview.score.recorded?.insufficientMessage).toEqual(expect.any(String));
    expect(overview.score.current?.score).toBeNull();
    expect(overview.statuses.detected).toBe(1);
  });

  it('has empty results, not sample data, when nothing was detected', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, [{ path: 'src/values.ts', content: FILLER }]);
    expect(await db.analysisIssue.count({ where: { analysisId: id } })).toBe(0);
    const overview = await getAnalysisOverview(tenant, id);
    expect(overview.statuses).toEqual({ open: 0, acknowledged: 0, resolved: 0, ignored: 0, unresolved: 0, detected: 0 });
    expect(overview.score.recorded).toMatchObject({ status: 'OK', score: 100, totalIssues: 0 });
    expect(overview.facets).toEqual({ rules: [], kinds: { debt: 0, security: 0 }, languages: [] });
    expect(await getIssueDistributions(tenant, id)).toMatchObject({ total: 0, category: [], language: [] });
    expect((await getHotspots(tenant, id)).files).toEqual([]);
    expect(await listIssues(tenant, id)).toMatchObject({ total: 0, items: [], page: 1, pageCount: 1 });
  });

  it('has no results while an analysis is in progress or after it failed', async () => {
    const { tenant, project } = await setup();
    const { id: running } = await startAnalysis(tenant, project.id);
    expect(isActiveStatus((await getAnalysis(tenant, running)).status)).toBe(true);
    expect(await getAnalysisOverview(tenant, running)).toMatchObject({ evaluated: false, statuses: { detected: 0 }, score: { evaluated: false, recorded: null } });
    expect(await compareAnalyses(tenant, running)).toMatchObject({ ready: false, base: null, comparison: null });

    source.failures.resolveCommit = [new GitHubError('not_found', 404)];
    await processNextJob('test-worker', { ...analysisConfig(), heartbeatMs: 25 });
    const failed = await getAnalysis(tenant, running);
    expect(failed.status).toBe('FAILED');
    expect(failed.errorCode).toEqual(expect.any(String));
    expect(isRetryableStatus(failed.status)).toBe(true);
    expect(await getAnalysisOverview(tenant, running)).toMatchObject({ evaluated: false, status: 'FAILED', statuses: { detected: 0 } });
    expect(await db.analysisIssue.count({ where: { analysisId: running } })).toBe(0);
  });
});

describe('issue explorer', () => {
  it('filters by severity, category, status, language, rule, path and confidence in the database', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const rows = await db.analysisIssue.findMany({ where: { analysisId: id } });
    const ids = async (input: Parameters<typeof listIssues>[2]) => (await listIssues(tenant, id, input)).items.map((issue) => issue.id).sort();
    const expected = (keep: (row: (typeof rows)[number]) => boolean) => rows.filter(keep).map((row) => row.id).sort();

    expect(await ids({ severity: 'HIGH' })).toEqual(expected((row) => row.severity === 'HIGH'));
    expect(await ids({ severity: ['HIGH', 'INFO'] })).toEqual(expected((row) => row.severity === 'HIGH' || row.severity === 'INFO'));
    expect(await ids({ category: 'COMPLEXITY' })).toEqual(expected((row) => row.category === 'COMPLEXITY'));
    expect(await ids({ language: 'javascript' })).toEqual(expected((row) => row.filePath === 'web/view.js'));
    expect(await ids({ ruleId: 'maintainability/todo-marker' })).toEqual(expected((row) => row.ruleId === 'maintainability/todo-marker'));
    expect(await ids({ path: 'SRC/UTIL' })).toEqual(expected((row) => row.filePath === 'src/util.ts'));
    const cut = Math.min(...rows.map((row) => row.confidenceScore)) + 1;
    expect(await ids({ minConfidence: cut })).toEqual(expected((row) => row.confidenceScore >= cut));
    expect(await ids({ maxConfidence: cut - 1 })).toEqual(expected((row) => row.confidenceScore <= cut - 1));
    expect(await ids({ severity: 'INFO', language: 'typescript' })).toEqual(expected((row) => row.severity === 'INFO' && row.language === 'typescript'));

    const complexity = await issueOf(id, 'complexity/high-cyclomatic');
    const marker = await issueOf(id, 'maintainability/todo-marker', 'web/view.js');
    await updateIssueStatus(tenant, complexity.id, { status: 'RESOLVED' });
    await updateIssueStatus(tenant, marker.id, { status: 'WONT_FIX' });
    expect(await ids({ state: 'resolved' })).toEqual([complexity.id]);
    expect(await ids({ state: 'ignored' })).toEqual([marker.id]);
    expect(await ids({ state: 'open' })).toEqual(expected((row) => row.id !== complexity.id && row.id !== marker.id));
    expect(await ids({ state: ['resolved', 'ignored'] })).toEqual([complexity.id, marker.id].sort());
    expect(await ids({ status: 'ACKNOWLEDGED' })).toEqual([]);

    for (const input of [{ severity: 'URGENT' }, { state: 'closed' }, { sort: 'title' }, { minConfidence: 101 }, { language: 'Type Script' }, { page: 0 }]) {
      expect(await rejection(listIssues(tenant, id, input as never))).toBe('ZOD');
    }
  });

  it('searches title, description, rule ID and file path, case-insensitively', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const rows = await db.analysisIssue.findMany({ where: { analysisId: id } });
    const found = async (q: string) => (await listIssues(tenant, id, { q })).items.map((issue) => issue.id).sort();
    const has = (row: (typeof rows)[number], text: string) => [row.title, row.description, row.ruleId, row.filePath].some((value) => value.toLowerCase().includes(text.toLowerCase()));

    expect(await found('TODO-MARKER')).toEqual(rows.filter((row) => row.ruleId === 'maintainability/todo-marker').map((row) => row.id).sort());
    expect(await found('view.js')).toEqual(rows.filter((row) => row.filePath === 'web/view.js').map((row) => row.id).sort());
    const titleWord = (await issueOf(id, 'complexity/high-cyclomatic')).title.split(' ').find((word) => word.length > 4) ?? 'route';
    expect(await found(titleWord.toUpperCase())).toEqual(rows.filter((row) => has(row, titleWord)).map((row) => row.id).sort());
    expect(await found('no such text anywhere')).toEqual([]);
    // Wildcards are text, not patterns.
    expect(await found('%')).toEqual(rows.filter((row) => has(row, '%')).map((row) => row.id).sort());
  });

  it('sorts by severity, confidence, effort, path and line, and pages without overlap', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const rows = await db.analysisIssue.findMany({ where: { analysisId: id } });
    const column = async <K extends 'severity' | 'confidenceScore' | 'effortMinutes' | 'filePath' | 'startLine'>(input: Parameters<typeof listIssues>[2], key: K) => (await listIssues(tenant, id, input)).items.map((issue) => issue[key]);
    const rank = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
    const ascending = (values: (number | string)[]) => values.every((value, index) => index === 0 || (values[index - 1] as number | string) <= value);

    expect(ascending((await column({}, 'severity')).map((value) => -rank.indexOf(value)))).toBe(true);
    expect(ascending((await column({ sort: 'severity', direction: 'asc' }, 'severity')).map((value) => rank.indexOf(value)))).toBe(true);
    expect(ascending((await column({ sort: 'confidence' }, 'confidenceScore')).map((value) => -value))).toBe(true);
    expect(ascending(await column({ sort: 'confidence', direction: 'asc' }, 'confidenceScore'))).toBe(true);
    expect(ascending((await column({ sort: 'effort' }, 'effortMinutes')).map((value) => -value))).toBe(true);
    expect(ascending(await column({ sort: 'path' }, 'filePath'))).toBe(true);
    expect(ascending([...(await column({ sort: 'path', direction: 'desc' }, 'filePath'))].reverse())).toBe(true);
    expect(ascending(await column({ sort: 'line' }, 'startLine'))).toBe(true);
    expect(await listIssues(tenant, id, { sort: 'line' })).toMatchObject({ sort: 'line', direction: 'asc' });

    const seen: string[] = [];
    for (let page = 1; page <= rows.length; page += 1) {
      const result = await listIssues(tenant, id, { page, pageSize: 1, sort: 'path' });
      expect(result).toMatchObject({ page, pageSize: 1, pageCount: rows.length, total: rows.length });
      seen.push(...result.items.map((issue) => issue.id));
    }
    expect(new Set(seen).size).toBe(rows.length);
    // A page past the end answers the last page instead of an empty one.
    expect(await listIssues(tenant, id, { page: 999, pageSize: 2 })).toMatchObject({ page: Math.ceil(rows.length / 2) });
    // Filters change the total the pages are counted from.
    expect(await listIssues(tenant, id, { severity: 'HIGH', pageSize: 1 })).toMatchObject({ total: rows.filter((row) => row.severity === 'HIGH').length });
  });
});

describe('issue detail and code viewer', () => {
  it('describes the issue with its real location, evidence, remediation and the rule as it ran', async () => {
    const { tenant, project } = await setup();
    await updateRuleConfiguration(tenant, project.id, { ruleId: 'complexity/high-cyclomatic', thresholds: { threshold: 12 } });
    const id = await analyze(tenant, project.id, REPOSITORY);
    const issue = await issueOf(id, 'complexity/high-cyclomatic');
    const detail = await getIssue(tenant, issue.id);

    // `export function route` is on line 2 of src/app.ts and its body ends 20 lines later.
    expect(detail).toMatchObject({ filePath: 'src/app.ts', language: 'typescript', startLine: 2, endLine: 22, symbolName: 'route', current: true, analysis: { commitSha: COMMIT_SHA, repositoryFullName: 'acme/alpha' } });
    expect(detail.evidence).toMatchObject({ metric: 'cyclomaticComplexity', value: 18, threshold: 12 });
    expect(detail.remediation).toEqual(expect.stringContaining('-'));
    expect(detail.estimatedEffortMinutes).toBeGreaterThan(0);
    expect(detail.rule).toMatchObject({ id: 'complexity/high-cyclomatic', detectedWithVersion: 1, detection: 'AST', certainty: 'DEFINITE', thresholdsRecorded: true, severityOverride: null });
    expect(detail.rule?.languages).toEqual(expect.arrayContaining(['typescript', 'javascript']));
    expect(detail.rule?.thresholds.find((threshold) => threshold.key === 'threshold')).toMatchObject({ value: 12, default: 15 });
    expect(detail.history.map((event) => event.type)).toEqual(['DETECTED']);
  });

  it('reads the code of an issue from the repository at the analyzed commit', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const issue = await issueOf(id, 'complexity/high-cyclomatic');
    source.calls = [];

    const code = await getIssueCode(tenant, issue.id);
    if (!code.available) throw new Error(code.reason);
    expect(fileCalls()).toEqual([{ method: 'getFileContent', token: null, ref: { owner: 'acme', name: 'alpha' }, argument: `${COMMIT_SHA}:src/app.ts` }]);
    expect(code).toMatchObject({ filePath: 'src/app.ts', startLine: 2, endLine: 22, from: 1, to: 22 + CODE_CONTEXT_LINES, language: 'typescript', highlighted: true, truncated: false, totalLines: 142 });
    expect(code.githubUrl).toBe(`https://github.com/acme/alpha/blob/${COMMIT_SHA}/src/app.ts#L2-L22`);
    const text = (number: number) => code.lines.find((line) => line.number === number)?.tokens.map((token) => token.text).join('');
    expect(text(1)).toBe('// TODO: split this module');
    expect(text(2)).toBe('export function route(value: number) {');
    expect(text(22)).toBe('}');
    expect(code.lines.find((line) => line.number === 2)?.tokens.slice(0, 3)).toEqual([{ text: 'export', kind: 'keyword' }, { text: ' ', kind: 'plain' }, { text: 'function', kind: 'keyword' }]);
    expect(code.lines.find((line) => line.number === 1)?.tokens).toEqual([{ text: '// TODO: split this module', kind: 'comment' }]);
    expect(code.lines.length).toBeLessThanOrEqual(MAX_CODE_LINES);
  });

  it('says why code cannot be shown, and never shows anything in its place', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const issue = await issueOf(id, 'complexity/high-cyclomatic');
    const reason = async () => {
      const code = await getIssueCode(tenant, issue.id);
      expect(code).not.toHaveProperty('lines');
      return code.available ? 'AVAILABLE' : [code.reason, code.message];
    };

    delete source.files['src/app.ts'];
    expect(await reason()).toEqual(['FILE_NOT_FOUND', CODE_UNAVAILABLE_MESSAGE.FILE_NOT_FOUND]);
    source.files['src/app.ts'] = 'x'.repeat(MAX_CODE_FILE_BYTES + 1);
    expect(await reason()).toEqual(['FILE_TOO_LARGE', CODE_UNAVAILABLE_MESSAGE.FILE_TOO_LARGE]);
    source.files['src/app.ts'] = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);
    expect(await reason()).toEqual(['BINARY_FILE', CODE_UNAVAILABLE_MESSAGE.BINARY_FILE]);
    source.files['src/app.ts'] = 'one line\n';
    expect(await reason()).toEqual(['LINE_OUT_OF_RANGE', CODE_UNAVAILABLE_MESSAGE.LINE_OUT_OF_RANGE]);
    source.failures.getFileContent = [new GitHubError('rate_limited', 403)];
    expect(await reason()).toEqual(['RATE_LIMITED', CODE_UNAVAILABLE_MESSAGE.RATE_LIMITED]);
    source.failures.getFileContent = [new GitHubError('forbidden', 403)];
    expect(await reason()).toEqual(['ACCESS_REVOKED', CODE_UNAVAILABLE_MESSAGE.ACCESS_REVOKED]);

    // The link to GitHub is still offered: it is built from validated parts, not from the content.
    expect((await getIssueCode(tenant, issue.id)).githubUrl).toBe(`https://github.com/acme/alpha/blob/${COMMIT_SHA}/src/app.ts#L2-L22`);

    const calls = fileCalls().length;
    await db.analysis.update({ where: { id }, data: { repositoryId: null } });
    expect(await reason()).toEqual(['REPOSITORY_UNAVAILABLE', CODE_UNAVAILABLE_MESSAGE.REPOSITORY_UNAVAILABLE]);
    await db.analysis.update({ where: { id }, data: { commitSha: null } });
    expect(await reason()).toEqual(['NO_COMMIT', CODE_UNAVAILABLE_MESSAGE.NO_COMMIT]);
    expect(fileCalls().length).toBe(calls);
  });

  it('renders repository content as text, so markup in a source file is never HTML', async () => {
    const { tenant, project } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const issue = await issueOf(id, 'maintainability/todo-marker', 'web/view.js');
    const code = await getIssueCode(tenant, issue.id);
    if (!code.available) throw new Error(code.reason);
    expect(code).toMatchObject({ startLine: 2, language: 'javascript' });
    expect(code.lines[0]?.tokens.some((token) => token.kind === 'string' && token.text.includes('<script>alert(2)</script>'))).toBe(true);

    const html = renderToStaticMarkup(view(JSON.parse(JSON.stringify(code))));
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;&lt;script&gt;alert(2)&lt;/script&gt;');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('dangerouslySetInnerHTML');
    // Line numbers, the highlighted issue line and the pinned link are in the output.
    expect(html).toMatch(/data-line="2" data-highlighted="true"/);
    expect(html).not.toMatch(/data-line="1" data-highlighted/);
    expect(html).toContain(`href="https://github.com/acme/alpha/blob/${COMMIT_SHA}/web/view.js#L2"`);
    expect(html).toContain('rel="noopener noreferrer"');

    const missing = renderToStaticMarkup(view({ ...JSON.parse(JSON.stringify(code)), available: false, reason: 'FILE_NOT_FOUND', message: CODE_UNAVAILABLE_MESSAGE.FILE_NOT_FOUND, lines: undefined }));
    expect(missing).toContain(CODE_UNAVAILABLE_MESSAGE.FILE_NOT_FOUND);
    expect(missing).not.toContain('<pre');
  });

  it('classifies syntax without producing markup, and limits what it returns', () => {
    const text = `const a = "<b>x</b>"; // note\nlet n = 42;\n${'y'.repeat(MAX_HIGHLIGHT_LINE_LENGTH + 50)}\n`;
    const result = highlightLines({ path: 'a.ts', language: 'typescript', text, from: 1, to: 99 });
    expect(result).toMatchObject({ totalLines: 3, highlighted: true });
    expect(result.lines[0]?.tokens).toEqual([
      { text: 'const', kind: 'keyword' },
      { text: ' a = ', kind: 'plain' },
      { text: '"<b>x</b>"', kind: 'string' },
      { text: '; ', kind: 'plain' },
      { text: '// note', kind: 'comment' },
    ]);
    expect(result.lines[1]?.tokens).toContainEqual({ text: '42', kind: 'number' });
    expect(result.lines[2]?.tokens.map((token) => token.text).join('').length).toBe(MAX_HIGHLIGHT_LINE_LENGTH + 1);
    for (const line of result.lines) expect(line.tokens.every((token) => typeof token.text === 'string')).toBe(true);

    const plain = highlightLines({ path: 'a.vue', language: 'vue', text: '<template><p>hi</p></template>\n', from: 1, to: 1 });
    expect(plain).toMatchObject({ highlighted: false, lines: [{ number: 1, tokens: [{ text: '<template><p>hi</p></template>', kind: 'plain' }] }] });
    expect(highlightLines({ path: 'broken.ts', language: 'typescript', text: 'function ( {{{ "unterminated\n', from: 1, to: 1 }).lines).toHaveLength(1);
  });

  it('builds GitHub links only from validated, encoded parts', () => {
    expect(githubBlobUrl({ repository: 'acme/alpha', commitSha: COMMIT_SHA, path: 'src/a b#c?d%.ts', startLine: 3, endLine: 9 })).toBe(`https://github.com/acme/alpha/blob/${COMMIT_SHA}/src/a%20b%23c%3Fd%25.ts#L3-L9`);
    expect(githubBlobUrl({ repository: 'acme/alpha', commitSha: COMMIT_SHA, path: 'a.ts', startLine: 3, endLine: 3 })).toBe(`https://github.com/acme/alpha/blob/${COMMIT_SHA}/a.ts#L3`);
    expect(githubBlobUrl({ repository: 'acme/alpha', commitSha: COMMIT_SHA, path: 'a.ts', startLine: -1 })).toBe(`https://github.com/acme/alpha/blob/${COMMIT_SHA}/a.ts`);
    for (const path of ['../secret', 'a/../../b', '/etc/passwd', 'a//b', 'a\\b', 'a\nb', '', './a']) expect(githubBlobUrl({ repository: 'acme/alpha', commitSha: COMMIT_SHA, path })).toBeNull();
    for (const repository of ['acme', 'acme/alpha/extra', 'acme/..', '.acme/alpha', 'acme/al pha', 'javascript:alert(1)/x', 'evil.com/a?b', null]) expect(githubBlobUrl({ repository, commitSha: COMMIT_SHA, path: 'a.ts' })).toBeNull();
    for (const commitSha of ['main', 'HEAD', `${COMMIT_SHA}/../x`, '', null]) expect(githubBlobUrl({ repository: 'acme/alpha', commitSha, path: 'a.ts' })).toBeNull();
    expect(repositoryPathSegments('src/a b.ts')).toEqual(['src', 'a b.ts']);
    expect(parseRepositoryFullName('acme/alpha')).toEqual({ owner: 'acme', name: 'alpha' });
  });
});

describe('issue lifecycle from the results page', () => {
  it('acknowledges, resolves, reopens and ignores an issue, and keeps the history', async () => {
    const { tenant, project, user } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const issue = await issueOf(id, 'complexity/high-cyclomatic');

    await updateIssueStatus(tenant, issue.id, { status: 'ACKNOWLEDGED' });
    await updateIssueStatus(tenant, issue.id, { status: 'RESOLVED', note: 'Split into helpers' });
    await updateIssueStatus(tenant, issue.id, { status: 'OPEN' });
    await updateIssueStatus(tenant, issue.id, { status: 'WONT_FIX', note: 'Legacy module' });

    const history = await getIssueHistory(tenant, issue.id);
    expect([...history.events].reverse().map((event) => [event.type, event.fromStatus, event.toStatus, event.note, event.actor?.id ?? null])).toEqual([
      ['DETECTED', null, 'OPEN', null, null],
      ['STATUS_CHANGED', 'OPEN', 'ACKNOWLEDGED', null, user.id],
      ['STATUS_CHANGED', 'ACKNOWLEDGED', 'RESOLVED', 'Split into helpers', user.id],
      ['STATUS_CHANGED', 'RESOLVED', 'OPEN', null, user.id],
      ['STATUS_CHANGED', 'OPEN', 'WONT_FIX', 'Legacy module', user.id],
    ]);
    expect(await getIssue(tenant, issue.id)).toMatchObject({ status: 'WONT_FIX', statusNote: 'Legacy module', statusChangedBy: { id: user.id } });
  });

  it('does not treat "resolved" as a code change: the next analysis reports what it still finds', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, REPOSITORY);
    const issue = await issueOf(first, 'complexity/high-cyclomatic');
    await updateIssueStatus(tenant, issue.id, { status: 'RESOLVED' });

    const second = await analyze(tenant, project.id, REPOSITORY);
    const again = await issueOf(second, 'complexity/high-cyclomatic');
    expect(again).toMatchObject({ fingerprint: issue.fingerprint, status: 'RESOLVED', startLine: 2 });
    // It was detected in both analyses without a gap, so the history has the decision and nothing else.
    expect((await getIssueHistory(tenant, again.id)).events.map((event) => event.type)).toEqual(['STATUS_CHANGED', 'DETECTED']);
    // The older analysis is history now: its issue can be read but no longer changed.
    expect(await getIssue(tenant, issue.id)).toMatchObject({ current: false });
    expect(await rejection(updateIssueStatus(tenant, issue.id, { status: 'OPEN' }))).toBe('CONFLICT');
    // The comparison shows it as still detected although it was marked resolved.
    const comparison = await compareAnalyses(tenant, second, { bucket: 'persistent' });
    expect(comparison.comparison?.items.find((item) => item.id === again.id)).toMatchObject({ baseStatus: 'RESOLVED', inHead: true, status: 'RESOLVED' });
  });
});

describe('analysis comparison', () => {
  async function two() {
    const account = await setup();
    const first = await analyze(account.tenant, account.project.id, REPOSITORY);
    const second = await analyze(account.tenant, account.project.id, CHANGED);
    const [before, after] = await Promise.all([db.analysisIssue.findMany({ where: { analysisId: first } }), db.analysisIssue.findMany({ where: { analysisId: second } })]);
    return { ...account, first, second, before, after };
  }

  it('finds new, no-longer-detected, persistent and re-rated issues by fingerprint', async () => {
    const { tenant, first, second, before, after } = await two();
    const old = new Map(before.map((row) => [row.fingerprint, row]));
    const now = new Map(after.map((row) => [row.fingerprint, row]));
    const rank = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
    const expected = {
      new: after.filter((row) => !old.has(row.fingerprint)).length,
      gone: before.filter((row) => !now.has(row.fingerprint)).length,
      persistent: after.filter((row) => old.get(row.fingerprint)?.severity === row.severity).length,
      increased: after.filter((row) => old.has(row.fingerprint) && rank.indexOf(row.severity) > rank.indexOf(old.get(row.fingerprint)?.severity ?? row.severity)).length,
      decreased: after.filter((row) => old.has(row.fingerprint) && rank.indexOf(row.severity) < rank.indexOf(old.get(row.fingerprint)?.severity ?? row.severity)).length,
    };

    const result = await compareAnalyses(tenant, second);
    expect(result).toMatchObject({ ready: true, base: { id: first, number: 1 }, head: { id: second, number: 2 } });
    expect(result.candidates.map((candidate) => candidate.id)).toEqual([first]);
    expect(result.comparison).toMatchObject({ totals: expected, scoreComparable: true, scoreNote: null, rules: { excluded: [], unverified: [] }, bucket: 'new' });
    expect(expected.new).toBeGreaterThan(0);
    expect(expected.gone).toBeGreaterThan(0);
    expect(expected.persistent).toBeGreaterThan(0);
    expect(expected.increased).toBe(1);

    expect(result.comparison?.items.map((item) => [item.filePath, item.inHead, item.baseSeverity])).toEqual([['src/extra.ts', true, null]]);
    const gone = await compareAnalyses(tenant, second, { base: first, bucket: 'gone' });
    expect(gone.comparison?.items.map((item) => [item.filePath, item.inHead])).toEqual(before.filter((row) => !now.has(row.fingerprint)).map((row) => [row.filePath, false]));
    expect(gone.comparison?.items.every((item) => item.filePath === 'src/util.ts')).toBe(true);
    const increased = await compareAnalyses(tenant, second, { bucket: 'increased' });
    expect(increased.comparison?.items).toMatchObject([{ ruleId: 'complexity/high-cyclomatic', baseSeverity: 'HIGH', severity: 'CRITICAL', inHead: true }]);

    // Metrics are the two recorded scores.
    const [scoreBefore, scoreAfter] = await Promise.all([db.debtScore.findUniqueOrThrow({ where: { analysisId: first } }), db.debtScore.findUniqueOrThrow({ where: { analysisId: second } })]);
    expect(result.base).toMatchObject({ score: scoreBefore.score, totalIssues: scoreBefore.totalIssues, high: scoreBefore.highCount, estimatedEffortMinutes: scoreBefore.estimatedEffortMinutes, analyzedFiles: 3 });
    expect(result.head).toMatchObject({ score: scoreAfter.score, totalIssues: scoreAfter.totalIssues, critical: scoreAfter.criticalCount, analyzedFiles: 3 });

    // Compared the other way round, new and gone swap.
    const reverse = await compareAnalyses(tenant, first, { base: second });
    expect(reverse.comparison?.totals).toMatchObject({ new: expected.gone, gone: expected.new, increased: expected.decreased, decreased: expected.increased });
  });

  it('leaves rules out of the issue comparison when they did not run the same way', async () => {
    const { tenant, first, second, before, after } = await two();
    const full = (await compareAnalyses(tenant, second)).comparison?.totals;

    await db.analysisRuleRun.update({ where: { analysisId_ruleId: { analysisId: first, ruleId: 'maintainability/todo-marker' } }, data: { ruleVersion: 99 } });
    const versioned = await compareAnalyses(tenant, second);
    expect(versioned.comparison?.rules.excluded).toEqual([{ ruleId: 'maintainability/todo-marker', reason: 'VERSION', baseVersion: 99, headVersion: 1 }]);
    expect(versioned.comparison?.rules.comparable).not.toContain('maintainability/todo-marker');
    const markers = (rows: typeof after) => rows.filter((row) => row.ruleId === 'maintainability/todo-marker').length;
    expect(markers(after)).toBeGreaterThan(0);
    const sum = (totals: Record<string, number> | undefined) => Object.values(totals ?? {}).reduce((total, count) => total + count, 0);
    // No TODO issue is reported as new, gone or persistent any more.
    expect(sum(full) - sum(versioned.comparison?.totals)).toBe(new Set([...before, ...after].filter((row) => row.ruleId === 'maintainability/todo-marker').map((row) => row.fingerprint)).size);
    for (const bucket of ['new', 'gone', 'persistent'] as const) {
      expect((await compareAnalyses(tenant, second, { bucket })).comparison?.items.some((item) => item.ruleId === 'maintainability/todo-marker')).toBe(false);
    }

    await db.analysisRuleRun.update({ where: { analysisId_ruleId: { analysisId: second, ruleId: 'complexity/high-cyclomatic' } }, data: { thresholds: { threshold: 5, critical: 25 } } });
    const configured = await compareAnalyses(tenant, second, { bucket: 'increased' });
    expect(configured.comparison?.rules.excluded).toContainEqual({ ruleId: 'complexity/high-cyclomatic', reason: 'CONFIGURATION', baseVersion: 1, headVersion: 1 });
    expect(configured.comparison?.totals.increased).toBe(0);
  });

  it('compares rule runs by version, status, thresholds and severity override', () => {
    const run = (ruleId: string, overrides: Partial<{ ruleVersion: number; status: 'COMPLETED' | 'FAILED' | 'DISABLED'; thresholds: Record<string, number> | null; severityOverride: 'HIGH' | null }> = {}) => ({ ruleId, ruleVersion: 1, status: 'COMPLETED' as const, thresholds: { limit: 10, max: 20 } as Record<string, number> | null, severityOverride: null, ...overrides });
    const result = compareRuleRuns(
      [run('a'), run('b'), run('c'), run('d'), run('e', { status: 'DISABLED' }), run('f', { status: 'DISABLED' }), run('g', { thresholds: null }), run('h')],
      [run('a', { thresholds: { max: 20, limit: 10 } }), run('b', { ruleVersion: 2 }), run('c', { thresholds: { limit: 11, max: 20 } }), run('d', { severityOverride: 'HIGH' }), run('e', { status: 'DISABLED' }), run('f'), run('g'), run('i')],
    );
    expect(result.comparable).toEqual(['a', 'g']);
    expect(result.unverified).toEqual(['g']);
    expect(result.excluded.map((rule) => [rule.ruleId, rule.reason])).toEqual([['b', 'VERSION'], ['c', 'CONFIGURATION'], ['d', 'CONFIGURATION'], ['f', 'NOT_RUN'], ['h', 'NOT_RUN'], ['i', 'NOT_RUN']]);
  });

  it('does not compare scores of different methodologies, or analyses that cannot be compared', async () => {
    const { tenant, project, first, second } = await two();
    await db.debtScore.update({ where: { analysisId: first }, data: { methodologyVersion: 1 } });
    expect((await compareAnalyses(tenant, second)).comparison).toMatchObject({ scoreComparable: false, scoreNote: 'METHODOLOGY' });
    await db.debtScore.update({ where: { analysisId: first }, data: { methodologyVersion: 2, status: 'INSUFFICIENT_DATA', score: null } });
    expect((await compareAnalyses(tenant, second)).comparison).toMatchObject({ scoreComparable: false, scoreNote: 'INSUFFICIENT_DATA' });

    expect(await rejection(compareAnalyses(tenant, second, { base: second }))).toBe('CONFLICT');
    expect(await rejection(compareAnalyses(tenant, second, { base: 'missing' }))).toBe('NOT_FOUND');
    expect(await rejection(compareAnalyses(tenant, second, { bucket: 'all' as never }))).toBe('ZOD');

    // An analysis of another project of the same organization is not a valid base.
    const other = await createProject(tenant, { name: 'Beta', repositoryUrl: 'https://github.com/acme/beta' });
    const foreign = await analyze(tenant, other.id, REPOSITORY);
    expect(await rejection(compareAnalyses(tenant, second, { base: foreign }))).toBe('NOT_FOUND');
    expect(await compareAnalyses(tenant, foreign)).toMatchObject({ ready: true, base: null, comparison: null, candidates: [] });

    // Neither is one that never completed.
    const { id: pending } = await startAnalysis(tenant, project.id);
    expect(await rejection(compareAnalyses(tenant, second, { base: pending }))).toBe('CONFLICT');
    expect(await rejection(compareAnalyses(tenant, pending, { base: first }))).toBe('CONFLICT');
  });
});

describe('who may see and change results', () => {
  it('hides analyses, issues, code and comparisons of other organizations', async () => {
    const { tenant, project } = await setup();
    const first = await analyze(tenant, project.id, REPOSITORY);
    const second = await analyze(tenant, project.id, CHANGED);
    const issue = await issueOf(second, 'complexity/high-cyclomatic');
    const outsider = await setup('eve@example.com', 'Eve');
    const theirs = await analyze(outsider.tenant, outsider.project.id, REPOSITORY);
    source.calls = [];

    const attempts = [
      () => getAnalysisOverview(outsider.tenant, second),
      () => getIssueDistributions(outsider.tenant, second),
      () => getHotspots(outsider.tenant, second),
      () => listIssues(outsider.tenant, second),
      () => getIssue(outsider.tenant, issue.id),
      () => getIssueHistory(outsider.tenant, issue.id),
      () => getIssueCode(outsider.tenant, issue.id),
      () => compareAnalyses(outsider.tenant, second),
      () => compareAnalyses(outsider.tenant, theirs, { base: first }),
      () => updateIssueStatus(outsider.tenant, issue.id, { status: 'RESOLVED' }),
      () => listRuleConfiguration(outsider.tenant, project.id),
      () => updateRuleConfiguration(outsider.tenant, project.id, { ruleId: 'maintainability/todo-marker', enabled: false }),
    ];
    for (const attempt of attempts) expect(await rejection(attempt())).toBe('NOT_FOUND');
    // Nothing was fetched from the repository for the outsider, and nothing changed.
    expect(fileCalls()).toEqual([]);
    expect((await db.analysisIssue.findUniqueOrThrow({ where: { id: issue.id } })).status).toBe('OPEN');
    expect(await db.debtRuleConfiguration.count()).toBe(0);

    // Even with a forged analysis→repository link, code is read only through the caller's own organization.
    const ownIssue = await issueOf(theirs, 'complexity/high-cyclomatic');
    const foreignRepository = await db.analysis.findUniqueOrThrow({ where: { id: second }, select: { repositoryId: true } });
    await db.analysis.update({ where: { id: theirs }, data: { repositoryId: foreignRepository.repositoryId } });
    expect(await getIssueCode(outsider.tenant, ownIssue.id)).toMatchObject({ available: false, reason: 'REPOSITORY_UNAVAILABLE' });
    expect(fileCalls()).toEqual([]);
  });

  it('lets members triage issues but only owners and admins change rules, for later analyses only', async () => {
    const { tenant, project, organization } = await setup();
    const id = await analyze(tenant, project.id, REPOSITORY);
    const guest = await signUp('Grace', 'grace@example.com');
    const member = (await addMember(organization.id, guest.user.id, 'MEMBER')).tenant;
    const admin = (await addMember(organization.id, (await signUp('Linus', 'linus@example.com')).user.id, 'ADMIN')).tenant;

    const issue = await issueOf(id, 'maintainability/todo-marker', 'src/app.ts');
    expect(await updateIssueStatus(member, issue.id, { status: 'ACKNOWLEDGED' })).toMatchObject({ changed: true });
    expect((await listRuleConfiguration(member, project.id)).length).toBeGreaterThan(0);
    expect(await rejection(updateRuleConfiguration(member, project.id, { ruleId: 'maintainability/todo-marker', enabled: false }))).toBe('FORBIDDEN');
    expect(await db.debtRuleConfiguration.count()).toBe(0);

    const before = await db.analysisIssue.findMany({ where: { analysisId: id }, orderBy: { id: 'asc' } });
    const runsBefore = await db.analysisRuleRun.findMany({ where: { analysisId: id }, orderBy: { ruleId: 'asc' } });
    expect(await updateRuleConfiguration(admin, project.id, { ruleId: 'maintainability/todo-marker', enabled: false })).toMatchObject({ enabled: false, customized: true });
    expect(await rejection(updateRuleConfiguration(admin, project.id, { ruleId: 'complexity/high-cyclomatic', thresholds: { threshold: 100_000 } }))).toBe('INVALID');
    // The analysis that already ran is untouched…
    expect(await db.analysisIssue.findMany({ where: { analysisId: id }, orderBy: { id: 'asc' } })).toEqual(before);
    expect(await db.analysisRuleRun.findMany({ where: { analysisId: id }, orderBy: { ruleId: 'asc' } })).toEqual(runsBefore);
    // …and the next one runs without the rule, which the comparison then leaves out.
    const next = await analyze(tenant, project.id, REPOSITORY);
    expect(await db.analysisIssue.count({ where: { analysisId: next, ruleId: 'maintainability/todo-marker' } })).toBe(0);
    expect((await compareAnalyses(tenant, next)).comparison?.rules.excluded).toEqual([{ ruleId: 'maintainability/todo-marker', reason: 'NOT_RUN', baseVersion: 1, headVersion: 1 }]);
    expect((await compareAnalyses(tenant, next, { bucket: 'gone' })).comparison?.totals.gone).toBe(0);
  });
});

describe('translations of the results views', () => {
  it('has Turkish text for the messages that are not literal t() calls', () => {
    const dynamic = [
      ...Object.values(CODE_UNAVAILABLE_MESSAGE),
      ...['Overview', 'Issues', 'Compare', 'Files', 'Rules', 'Open', 'Acknowledged', 'Resolved', 'Ignored', 'Acknowledge', 'Mark resolved', "Won't fix", 'False positive', 'Reopen'],
      ...['Syntax tree', 'Syntax tree and names', 'Token comparison', 'Comments', 'Heuristic', 'Definite', 'Potential', 'Detected', 'Detected again', 'No longer detected', 'Status changed'],
      ...['New', 'Persistent', 'Severity increased', 'Severity decreased', 'Technical Debt Score', 'Total issues', 'Critical', 'High', 'Medium', 'Low', 'Files analyzed', 'Estimated remediation effort'],
      ...['The rule changed between the two analyses', 'Thresholds or severity were configured differently', 'Did not run to completion in both analyses'],
      ...['Detected in this analysis but not in the earlier one.', 'Detected in both analyses with the same severity.', 'The analysis to compare with was not found in this project.', 'Only completed analyses with debt results can be compared.', 'Choose a different analysis to compare with.'],
      ...['Issue status updated.', 'Rule settings saved. They apply from the next analysis.'],
    ];
    expect(dynamic.filter((text) => !(text in tr))).toEqual([]);
  });
});
