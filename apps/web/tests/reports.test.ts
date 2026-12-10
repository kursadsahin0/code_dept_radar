import { asTenant } from '@/server/tenant-scope';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { startAnalysis } from '@/modules/analysis/service';
import { composeReport } from '@/modules/reports/compose';
import { CSV_BOM } from '@/modules/reports/csv';
import { loadProject, loadReportData, MAX_PDF_ISSUES, resolveSources } from '@/modules/reports/data';
import { createReportSchema, REPORT_SPEC, REPORT_TYPES, type ReportFormat, type ReportType } from '@/modules/reports/schemas';
import { createReport, deleteReport, getReport, listReports, openReportFile, previewReport, retryReport } from '@/modules/reports/service';
import { createProject, deleteProject } from '@/modules/projects/service';
import { analysisConfig } from '@/server/analysis/config';
import { processNextJob } from '@/server/analysis/worker';
import type { TenantContext } from '@/server/authz/context';
import { admin as db } from './admin-db';
import { setGitHubSourceForTests } from '@/server/github/source';
import { reportConfig } from '@/server/reports/config';
import { JSON_SCHEMA_VERSION } from '@/server/reports/exports';
import { assertPdf, renderPdf } from '@/server/reports/pdf';
import { claimReport, expireReports, fileNameFor, processNextReport, recoverStaleReports, runReport } from '@/server/reports/runner';
import { MemoryReportStorage, setReportStorageForTests } from '@/server/reports/storage';
import { FakeGitHubSource, repositoryArchive, type ArchiveEntry } from './analysis-fixtures';
import { addMember, signUp } from './helpers';

/*
 * Reports (P11) from analyses the real worker produced: every type in every format it offers, the
 * job system around generation, and the authorization of each operation.
 */

const lines = (count: number, line: (index: number) => string) => Array.from({ length: count }, (_, index) => line(index)).join('\n');
const complex = (name: string, complexity: number) => `export function ${name}(value: number) {\n  let total = value;\n${lines(complexity - 1, () => '  if (total > value) { total += value; }')}\n  return total;\n}\n`;
const WIDE = 'export function build(a: string, b: string, c: string, d: string, e: string, f: string, g: string) {\n  return [a, b, c, d, e, f, g];\n}\n';
// A file name and a TODO that a spreadsheet would read as a formula.
const FIRST: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${complex('route', 18)}` },
  { path: 'src/util.ts', content: WIDE },
  { path: 'src/=cmd.ts', content: '// TODO: =HYPERLINK("http://x")\nexport const x = 1;\n' },
];
const SECOND: ArchiveEntry[] = [
  { path: 'src/app.ts', content: `// TODO: split this module\n${complex('route', 18)}${complex('other', 22)}` },
  { path: 'src/=cmd.ts', content: '// TODO: =HYPERLINK("http://x")\nexport const x = 1;\n' },
];

let source: FakeGitHubSource;
let storage: MemoryReportStorage;
beforeEach(() => {
  source = new FakeGitHubSource();
  setGitHubSourceForTests(source);
  storage = new MemoryReportStorage();
  setReportStorageForTests(storage);
});
afterEach(() => setReportStorageForTests(null));

async function analyze(tenant: TenantContext, projectId: string, entries: ArchiveEntry[]) {
  source.archive = repositoryArchive(entries);
  const { id } = await startAnalysis(tenant, projectId);
  expect(await processNextJob('test-worker', { ...analysisConfig(), heartbeatMs: 25 })).toEqual({ analysisId: id, outcome: 'COMPLETED' });
  return id;
}

async function setup(email = 'ada@example.com', name = 'Ada') {
  const account = await signUp(name, email);
  const project = await createProject(account.tenant, { name: 'Çalışma Alanı', repositoryUrl: `https://github.com/acme/${name.toLowerCase()}` });
  const first = await analyze(account.tenant, project.id, FIRST);
  const second = await analyze(account.tenant, project.id, SECOND);
  return { ...account, project, first, second };
}

const config = () => ({ ...reportConfig(), heartbeatMs: 25, retryBaseMs: 0 });

async function generate(tenant: TenantContext, projectId: string, body: Record<string, unknown>) {
  const { id } = await createReport(tenant, projectId, { title: 'Rapor', ...body });
  const result = await processNextReport('test-runner', { reportId: id, config: config(), storage });
  return { id, outcome: result?.outcome };
}

async function fileOf(tenant: TenantContext, id: string) {
  const file = await openReportFile(tenant, id);
  return Buffer.from(await new Response(file.stream).arrayBuffer());
}

describe('report generation', () => {
  it('generates every report type in every format it offers', async () => {
    const { tenant, project } = await setup();
    for (const type of REPORT_TYPES) {
      for (const format of REPORT_SPEC[type].formats) {
        const { id, outcome } = await generate(tenant, project.id, { type, format, range: 'all', title: `${type} ${format}` });
        expect(outcome, `${type} ${format}`).toBe('COMPLETED');
        const report = await getReport(tenant, id);
        expect(report).toMatchObject({ status: 'COMPLETED', progress: 100, downloadable: true });
        const buffer = await fileOf(tenant, id);
        expect(buffer.length).toBe(report.fileSize);
        if (format === 'PDF') assertPdf(buffer);
        if (format === 'JSON') expect(JSON.parse(buffer.toString('utf8'))).toMatchObject({ schemaVersion: JSON_SCHEMA_VERSION });
        if (format === 'CSV') expect(buffer.subarray(0, 3).toString('utf8')).toBe(CSV_BOM);
        expect(report.summary?.sections.length).toBeGreaterThan(0);
      }
    }
  }, 120_000);

  it('writes a JSON export with every documented field and only stored data', async () => {
    const { tenant, project, second } = await setup();
    const { id } = await generate(tenant, project.id, { type: 'ANALYSIS', format: 'JSON' });
    const body = JSON.parse((await fileOf(tenant, id)).toString('utf8')) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(['schemaVersion', 'report', 'project', 'analysis', 'summary', 'issues', 'fileMetrics', 'history', 'comparison', 'generatedAt']);
    expect(body).toMatchObject({ report: { id, type: 'ANALYSIS' }, project: { id: project.id, name: 'Çalışma Alanı' }, analysis: { id: second } });
    const issues = body.issues as { location: { filePath: string } }[];
    const stored = await db.analysisIssue.count({ where: { analysisId: second, status: { in: ['OPEN', 'REOPENED', 'ACKNOWLEDGED'] } } });
    expect(issues).toHaveLength(stored);
    expect((body.fileMetrics as unknown[]).length).toBe(await db.analysisFile.count({ where: { analysisId: second } }));
    // No source code, no secrets.
    const text = JSON.stringify(body);
    expect(text).not.toContain('if (total > value)');
    expect(text).not.toMatch(/storage|secret|token/i);
  });

  it('writes CSV files that are safe to open in a spreadsheet', async () => {
    const { tenant, project, second } = await setup();
    const { id } = await generate(tenant, project.id, { type: 'TECHNICAL_DEBT', format: 'CSV', locale: 'tr' });
    const text = (await fileOf(tenant, id)).toString('utf8');
    expect(text.startsWith(CSV_BOM)).toBe(true);
    const rows = text.slice(1).split('\r\n').filter(Boolean);
    expect(rows[0]?.split(';')[0]).toBe('severity');
    expect(rows).toHaveLength((await db.analysisIssue.count({ where: { analysisId: second, status: { in: ['OPEN', 'REOPENED', 'ACKNOWLEDGED'] } } })) + 1);
    // The path that starts with "=" is neutralized; other cells keep their value.
    expect(text).toContain("'src/=cmd.ts".replace("'", '')); // the path itself does not start with "="
    expect(text).not.toMatch(/(^|;)=/m);
    expect(text).toContain('src/app.ts');
  });

  it('builds a Turkish PDF whose text uses an embedded font with Turkish glyphs', async () => {
    const { tenant, project } = await setup();
    const resolved = await resolveSources(tenant, project.id, 'EXECUTIVE_SUMMARY', { ...parameters('EXECUTIVE_SUMMARY', 'PDF'), locale: 'tr' }, new Date());
    const data = await asTenant(tenant.organizationId, () => loadReportData({ organizationId: tenant.organizationId, projectId: project.id, createdById: tenant.userId, type: 'EXECUTIVE_SUMMARY', parameters: resolved.parameters, requestedAt: new Date() }, MAX_PDF_ISSUES));
    const document = composeReport({ type: 'EXECUTIVE_SUMMARY', title: 'Yönetici özeti — Çalışma ığüşöç', parameters: resolved.parameters, project: await asTenant(tenant.organizationId, () => loadProject(tenant.organizationId, project.id)), data, generatedAt: new Date() });
    expect(document.sections.map((section) => section.title)).toContain('Bugünkü teknik borç');
    const { buffer, pages } = await renderPdf(document, { locale: 'tr', author: 'test', compress: false });
    assertPdf(buffer);
    expect(pages).toBeGreaterThan(2);
    const raw = buffer.toString('latin1');
    expect(raw).toMatch(/\/FontFile2/); // embedded TrueType
    expect(raw).toMatch(/Geist/);
    // The ToUnicode map of the embedded font maps glyphs back to ğ, ş and ı.
    for (const code of ['011f', '015f', '0131', '00e7']) expect(raw.toLowerCase()).toContain(`<${code}>`);
    expect(raw).toContain('/Lang (tr-TR)');
  });

  it('renders a long report on many pages and an empty report without failing', async () => {
    const many = composeReportStub(400);
    const long = await renderPdf(many, { locale: 'en', author: 'test' });
    assertPdf(long.buffer);
    expect(long.pages).toBeGreaterThan(10);
    const empty = await renderPdf({ ...many, sections: [{ id: 'overview', title: 'Overview', blocks: [] }, { id: 'findings', title: 'Findings', blocks: [{ kind: 'table', columns: [{ label: 'A', width: 1 }], rows: [], empty: 'Nothing.' }, { kind: 'chart', title: 'T', style: 'line', labels: [], series: [], format: 'integer', empty: 'No data.' }, { kind: 'bars', title: 'B', items: [], empty: 'None.' }] }] }, { locale: 'en', author: 'test' });
    assertPdf(empty.buffer);
    expect(empty.pages).toBe(3); // cover, contents, and both short sections on one page
  });

  it('pins its sources: a completed report is unchanged by later analyses', async () => {
    const { tenant, project, second } = await setup();
    const { id } = await generate(tenant, project.id, { type: 'ANALYSIS', format: 'JSON' });
    const before = await fileOf(tenant, id);
    const report = await getReport(tenant, id);
    expect(report.sources.map((s) => s.id)).toEqual([second]);
    expect(report.parameters.analysisId).toBe(second);
    await analyze(tenant, project.id, FIRST);
    expect((await fileOf(tenant, id)).equals(before)).toBe(true);
    expect((await getReport(tenant, id)).checksum).toBe(report.checksum);
  });

  it('states a methodology mismatch instead of comparing scores', async () => {
    const { tenant, project, first, second } = await setup();
    // Both scores valid, scored with different methodology versions.
    await db.debtScore.updateMany({ where: { analysisId: { in: [first, second] } }, data: { status: 'OK', score: 80 } });
    await db.debtScore.update({ where: { analysisId: first }, data: { methodologyVersion: 1 } });
    const { id, outcome } = await generate(tenant, project.id, { type: 'COMPARISON', format: 'JSON', analysisId: second, baseAnalysisId: first });
    expect(outcome).toBe('COMPLETED');
    const body = JSON.parse((await fileOf(tenant, id)).toString('utf8')) as { comparison: { scoreComparable: boolean; scoreNote: string } };
    expect(body.comparison).toMatchObject({ scoreComparable: false, scoreNote: 'METHODOLOGY' });
  });
});

describe('report requests', () => {
  it('validates the request', async () => {
    const { tenant, project, first } = await setup();
    const bad = [
      { type: 'EXECUTIVE_SUMMARY', format: 'CSV', title: 'x' },
      { type: 'ANALYSIS', format: 'PDF', title: '' },
      { type: 'ANALYSIS', format: 'PDF', title: 'a\u0000b' },
      { type: 'ANALYSIS', format: 'PDF', title: 'x'.repeat(121) },
      { type: 'ANALYSIS', format: 'PDF', title: 'x', sections: ['../etc'] },
      { type: 'HISTORICAL_ANALYTICS', format: 'PDF', title: 'x', range: 'custom', from: '2026-02-10', to: '2026-02-01' },
      { type: 'COMPARISON', format: 'PDF', title: 'x', analysisId: first, baseAnalysisId: first },
    ];
    for (const body of bad) await expect(createReport(tenant, project.id, body), JSON.stringify(body)).rejects.toThrow();
    await expect(createReport(tenant, project.id, { type: 'ANALYSIS', format: 'PDF', title: 'x', analysisId: 'missing' })).rejects.toMatchObject({ code: 'INVALID' });
    expect(await db.report.count()).toBe(0);
    expect(createReportSchema.safeParse({ type: 'ANALYSIS', format: 'PDF', title: '<script>alert(1)</script>' }).success).toBe(true);
  });

  it('previews what a request would read', async () => {
    const { tenant, project, second } = await setup();
    expect(await previewReport(tenant, project.id, { type: 'ANALYSIS', format: 'CSV', title: 'x', locale: 'tr' })).toMatchObject({ ready: true, analyses: [{ id: second }], csvDataset: 'SUMMARY', delimiter: 'SEMICOLON' });
    const empty = await createProject(tenant, { name: 'Empty', repositoryUrl: 'https://github.com/acme/empty' });
    expect(await previewReport(tenant, empty.id, { type: 'ANALYSIS', format: 'PDF', title: 'x' })).toMatchObject({ ready: false, reason: 'NO_DATA' });
  });

  it('is idempotent per key', async () => {
    const { tenant, project } = await setup();
    const body = { type: 'ANALYSIS', format: 'PDF', title: 'x', idempotencyKey: 'request-0001' };
    const first = await createReport(tenant, project.id, body);
    const again = await createReport(tenant, project.id, body);
    expect(again).toEqual({ id: first.id, created: false });
    expect(await db.report.count()).toBe(1);
  });

  it('lists reports with stats and filters', async () => {
    const { tenant, project } = await setup();
    await generate(tenant, project.id, { type: 'ANALYSIS', format: 'PDF' });
    await generate(tenant, project.id, { type: 'TECHNICAL_DEBT', format: 'CSV' });
    await createReport(tenant, project.id, { type: 'ANALYSIS', format: 'JSON', title: 'queued' });
    const all = await listReports(tenant, project.id, {});
    expect(all.stats).toMatchObject({ total: 3, completed: 2, generating: 1, failed: 0 });
    expect((await listReports(tenant, project.id, { format: 'CSV' })).reports.map((r) => r.format)).toEqual(['CSV']);
    expect((await listReports(tenant, project.id, { status: 'QUEUED' })).reports.map((r) => r.title)).toEqual(['queued']);
    expect((await listReports(tenant, project.id, { type: 'TECHNICAL_DEBT' })).total).toBe(1);
    expect((await listReports(tenant, project.id, { from: '2000-01-01', to: '2000-01-02' })).total).toBe(0);
    expect(all.reports.find((r) => r.status === 'QUEUED')?.downloadable).toBe(false);
  });
});

describe('report jobs', () => {
  it('reports progress while generating and claims a report once', async () => {
    const { tenant, project } = await setup();
    const { id } = await createReport(tenant, project.id, { type: 'ANALYSIS', format: 'PDF', title: 'x' });
    const claimed = await claimReport('runner-a', id);
    expect(claimed?.id).toBe(id);
    expect(await claimReport('runner-b', id)).toBeNull();
    expect(await getReport(tenant, id)).toMatchObject({ status: 'GENERATING', downloadable: false });
    await expect(openReportFile(tenant, id)).rejects.toMatchObject({ code: 'CONFLICT' });
    const stages: string[] = [];
    const watch = setInterval(() => void db.report.findUnique({ where: { id }, select: { stage: true } }).then((row) => row?.stage && stages.push(row.stage)), 5);
    expect(await runReport(claimed!, 'runner-a', config(), storage)).toBe('COMPLETED');
    clearInterval(watch);
    expect(await getReport(tenant, id)).toMatchObject({ status: 'COMPLETED', progress: 100, stage: null });
  });

  it('retries a temporary failure, then fails with a safe message', async () => {
    const { tenant, project } = await setup();
    storage.failPut = new Error('connect ECONNREFUSED 10.0.0.1:9000 secret-key');
    const { id } = await createReport(tenant, project.id, { type: 'ANALYSIS', format: 'CSV', title: 'x' });
    const outcomes: (string | undefined)[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) outcomes.push((await processNextReport('runner', { reportId: id, config: config(), storage }))?.outcome);
    expect(outcomes).toEqual(['RETRY', 'RETRY', 'FAILED']);
    const failed = await getReport(tenant, id);
    expect(failed).toMatchObject({ status: 'FAILED', canRetry: true, downloadable: false, error: { code: 'STORAGE_UNAVAILABLE' } });
    expect(JSON.stringify(failed)).not.toContain('ECONNREFUSED');
    expect(storage.files.size).toBe(0);

    storage.failPut = null;
    await retryReport(tenant, id);
    expect((await processNextReport('runner', { reportId: id, config: config(), storage }))?.outcome).toBe('COMPLETED');
    await expect(retryReport(tenant, id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('fails without retrying when the source analysis is gone', async () => {
    const { tenant, project, second } = await setup();
    const { id } = await createReport(tenant, project.id, { type: 'ANALYSIS', format: 'PDF', title: 'x', analysisId: second });
    await db.analysis.delete({ where: { id: second } });
    expect((await processNextReport('runner', { reportId: id, config: config(), storage }))?.outcome).toBe('FAILED');
    expect(await getReport(tenant, id)).toMatchObject({ status: 'FAILED', error: { code: 'SOURCE_MISSING' } });
  });

  it('times out instead of running forever', async () => {
    const { tenant, project } = await setup();
    const { id } = await createReport(tenant, project.id, { type: 'ANALYSIS', format: 'PDF', title: 'x' });
    expect((await processNextReport('runner', { reportId: id, config: { ...config(), timeoutMs: 1 }, storage }))?.outcome).toBe('FAILED');
    expect(await getReport(tenant, id)).toMatchObject({ status: 'FAILED', error: { code: 'TIMED_OUT' } });
  });

  it('fails when storage is not configured', async () => {
    const { tenant, project } = await setup();
    const { id } = await createReport(tenant, project.id, { type: 'ANALYSIS', format: 'PDF', title: 'x' });
    expect((await processNextReport('runner', { reportId: id, config: config(), storage: null }))?.outcome).toBe('FAILED');
    expect(await getReport(tenant, id)).toMatchObject({ status: 'FAILED', error: { code: 'STORAGE_NOT_CONFIGURED' } });
  });

  it('requeues the report of a dead runner, and ignores the late runner', async () => {
    const { tenant, project } = await setup();
    const { id } = await createReport(tenant, project.id, { type: 'ANALYSIS', format: 'PDF', title: 'x' });
    const claimed = await claimReport('dead-runner', id);
    await db.report.update({ where: { id }, data: { lockedAt: new Date(Date.now() - 120_000) } });
    expect(await recoverStaleReports(60_000)).toEqual({ requeued: 1, failed: 0 });
    expect(await getReport(tenant, id)).toMatchObject({ status: 'PENDING', error: { code: 'RUNNER_LOST' } });
    expect(await runReport(claimed!, 'dead-runner', config(), storage)).toBe('LOST');
    expect(storage.files.size).toBe(0);
    expect((await processNextReport('runner', { reportId: id, config: config(), storage }))?.outcome).toBe('COMPLETED');
  });

  it('expires reports after their retention and removes the file', async () => {
    const { tenant, project } = await setup();
    const { id } = await generate(tenant, project.id, { type: 'ANALYSIS', format: 'CSV' });
    await db.report.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await getReport(tenant, id)).toMatchObject({ status: 'EXPIRED', downloadable: false });
    expect(await expireReports(storage)).toBe(1);
    await expect(openReportFile(tenant, id)).rejects.toThrow(/expired/);
    expect(storage.files.size).toBe(0);
    expect(await db.report.findUnique({ where: { id }, select: { status: true, storageKey: true } })).toEqual({ status: 'EXPIRED', storageKey: null });
  });
});

describe('report authorization', () => {
  it('hides reports of other organizations', async () => {
    const { tenant, project } = await setup();
    const { id } = await generate(tenant, project.id, { type: 'ANALYSIS', format: 'PDF' });
    const stranger = await signUp('Eve', 'eve@example.com');
    for (const call of [() => getReport(stranger.tenant, id), () => openReportFile(stranger.tenant, id), () => deleteReport(stranger.tenant, id), () => retryReport(stranger.tenant, id), () => listReports(stranger.tenant, project.id, {}), () => createReport(stranger.tenant, project.id, { type: 'ANALYSIS', format: 'PDF', title: 'x' })]) {
      await expect(call()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
  });

  it('lets members delete only their own reports', async () => {
    const { tenant, project, organization } = await setup();
    const member = await signUp('Bob', 'bob@example.com');
    await addMember(organization.id, member.user.id, 'MEMBER');
    const bob: TenantContext = { userId: member.user.id, organizationId: organization.id, role: 'MEMBER' };
    const { id: adas } = await generate(tenant, project.id, { type: 'ANALYSIS', format: 'PDF' });
    const { id: bobs } = await generate(bob, project.id, { type: 'ANALYSIS', format: 'CSV' });
    expect((await getReport(bob, adas)).canDelete).toBe(false);
    await expect(deleteReport(bob, adas)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await deleteReport(bob, bobs);
    await deleteReport(tenant, adas);
    expect(storage.files.size).toBe(0);
    await expect(getReport(tenant, adas)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(openReportFile(tenant, adas)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('removes report files with their project', async () => {
    const { tenant, project } = await setup();
    await generate(tenant, project.id, { type: 'ANALYSIS', format: 'PDF' });
    expect(storage.files.size).toBe(1);
    await deleteProject(tenant, project.id);
    expect(storage.files.size).toBe(0);
    expect(await db.report.count()).toBe(0);
  });
});

describe('file names', () => {
  it('are transliterated, bounded and free of path characters', () => {
    const at = new Date('2026-12-09T10:00:00Z');
    expect(fileNameFor('Çalışma Raporu: Ağustos/Eylül', at, 'pdf')).toBe('calisma-raporu-agustos-eylul-2026-12-09.pdf');
    expect(fileNameFor('../../etc/passwd', at, 'csv')).toBe('etc-passwd-2026-12-09.csv');
    expect(fileNameFor('🚀', at, 'json')).toBe('report-2026-12-09.json');
    expect(fileNameFor('x'.repeat(300), at, 'pdf').length).toBeLessThanOrEqual(96);
  });
});

function parameters(type: ReportType, format: ReportFormat) {
  return { analysisId: null, baseAnalysisId: null, branch: null, range: 'all' as const, from: null, to: null, timeZone: 'Europe/Istanbul', severities: [], categories: [], sections: [], issueScope: 'UNRESOLVED' as const, csvDataset: format === 'CSV' ? (REPORT_SPEC[type].csv[0] ?? null) : null, delimiter: 'COMMA' as const, locale: 'en' as const };
}

function composeReportStub(rows: number) {
  return {
    title: 'Long report',
    kind: 'Technical debt',
    meta: [{ label: 'Project', value: 'Alpha' }],
    footer: 'Alpha',
    sections: [
      { id: 'issues', title: 'Issues', blocks: [{ kind: 'table' as const, columns: [{ label: 'Path', width: 4, mono: true }, { label: 'Description', width: 6 }], rows: Array.from({ length: rows }, (_, index) => [`src/very/long/path/${'segment/'.repeat(8)}file-${index}.ts`, `Description ${index} `.repeat(6)]), empty: '' }] },
      { id: 'records', title: 'Records', blocks: Array.from({ length: 40 }, (_, index) => ({ kind: 'record' as const, title: `Issue ${index}`, fields: [['Description', 'word '.repeat(80)] as [string, string]] })) },
    ],
  };
}
