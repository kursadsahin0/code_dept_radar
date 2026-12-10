import { asSystem } from '@/server/tenant-scope';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';

import { analyzeFile, ArchiveLimitError, buildIgnoreMatcher, readTar, type TarEntry } from '@cdr/analysis-engine';

import { cancelAnalysis, getAnalysis, getAnalysisActivity, getAnalysisProgress, listAnalysisFiles, retryAnalysis, startAnalysis } from '@/modules/analysis/service';
import { startAnalysisSchema } from '@/modules/analysis/schemas';
import { getDashboardData } from '@/modules/dashboard/queries';
import { createProject } from '@/modules/projects/service';
import { isValidBranchName } from '@/server/analysis/branch';
import { analysisConfig, type AnalysisConfig } from '@/server/analysis/config';
import { claimNextJob, finishJob, heartbeatJob, recoverStaleJobs } from '@/server/analysis/queue';
import { processNextJob } from '@/server/analysis/worker';
import { admin as db } from './admin-db';
import { setGitHubSourceForTests } from '@/server/github/source';
import { GitHubError } from '@/server/github/types';
import { COMMIT_SHA, FakeGitHubSource, repositoryArchive, tar } from './analysis-fixtures';
import { addMember, signUp } from './helpers';

const WORKER = 'test-worker';
/** Short timings, so retries and heartbeats happen within a test. */
const config = (overrides: Partial<AnalysisConfig> = {}): AnalysisConfig => ({ ...analysisConfig(), heartbeatMs: 25, retryBaseMs: 1_000, ...overrides });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let source: FakeGitHubSource;

beforeEach(() => {
  source = new FakeGitHubSource();
  setGitHubSourceForTests(source);
});

/** A user with a project that references a public GitHub repository by URL. */
async function setup(settings: { analysisBranch?: string; ignoredPaths?: string[] } = {}) {
  const account = await signUp('Ada', 'ada@example.com');
  const project = await createProject(account.tenant, { name: 'Alpha', repositoryUrl: 'https://github.com/acme/alpha', ...settings });
  return { ...account, project };
}

const analysisRow = (id: string) => db.analysis.findUniqueOrThrow({ where: { id }, include: { job: true, summary: true } });
const fileRows = async (analysisId: string) => new Map((await db.analysisFile.findMany({ where: { analysisId } })).map((file) => [file.filePath, file]));
const makeJobRunnable = (analysisId: string) => db.analysisJob.update({ where: { analysisId }, data: { runAfter: new Date(Date.now() - 1_000) } });
const archivesOnDisk = async () => (await readdir(path.join(tmpdir(), 'cdr-analysis')).catch(() => [] as string[])).filter((name) => name.endsWith('.tar.gz')).length;

describe('starting an analysis', () => {
  it('records the analysis as queued with one job and does no work in the request', async () => {
    const { tenant, project, user } = await setup();
    const started = await startAnalysis(tenant, project.id);

    const analysis = await analysisRow(started.id);
    expect(analysis).toMatchObject({ number: 1, status: 'QUEUED', trigger: 'MANUAL', triggeredById: user.id, repositoryFullName: 'acme/alpha', branch: null, commitSha: null, startedAt: null });
    expect(analysis.job).toMatchObject({ status: 'QUEUED', attempts: 0, maxAttempts: 3, lockedBy: null });
    expect(source.calls).toEqual([]);
  });

  it('refuses a second analysis of a project while one is in progress, even when both start at once', async () => {
    const { tenant, project } = await setup();
    const results = await Promise.allSettled([startAnalysis(tenant, project.id), startAnalysis(tenant, project.id)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } });
    await expect(startAnalysis(tenant, project.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await db.analysis.count()).toBe(1);
    expect(await db.analysisJob.count()).toBe(1);
  });

  it('needs a linked repository, an active project and a valid branch', async () => {
    const { tenant, project } = await setup();
    const unlinked = await createProject(tenant, { name: 'No repository' });
    await expect(startAnalysis(tenant, unlinked.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(startAnalysis(tenant, project.id, { branch: 'bad..branch' })).rejects.toMatchObject({ code: 'INVALID', field: 'branch' });
    await db.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } });
    await expect(startAnalysis(tenant, project.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await db.analysis.count()).toBe(0);
  });

  it('uses the requested branch, then the project setting, then the default branch of the repository', async () => {
    const { tenant, project } = await setup({ analysisBranch: 'develop' });
    const first = await startAnalysis(tenant, project.id, { branch: 'release/1.x' });
    expect((await processNextJob(WORKER, config()))?.outcome).toBe('COMPLETED');
    const second = await startAnalysis(tenant, project.id);
    await processNextJob(WORKER, config());
    await db.project.update({ where: { id: project.id }, data: { analysisBranch: null } });
    const third = await startAnalysis(tenant, project.id);
    await processNextJob(WORKER, config());

    expect(source.calls.filter((call) => call.method === 'resolveCommit').map((call) => call.argument)).toEqual(['release/1.x', 'develop', 'main']);
    // Only the analysis without a branch has to ask GitHub for the default one.
    expect(source.calls.filter((call) => call.method === 'getRepository')).toHaveLength(1);
    expect(await Promise.all([first, second, third].map(async (a) => (await analysisRow(a.id)).branch))).toEqual(['release/1.x', 'develop', 'main']);
  });

  it('validates branch names', () => {
    for (const valid of ['main', 'feature/login', 'release-1.2', 'v2']) expect(isValidBranchName(valid)).toBe(true);
    for (const invalid of ['', 'a b', 'a..b', '-x', '/x', 'x/', 'x.lock', 'x.', 'a//b', 'a~1', 'a:b', 'a@{1}', 'a\\b', 'a\nb', 'x'.repeat(256)]) expect(isValidBranchName(invalid)).toBe(false);
    expect(startAnalysisSchema.parse({ branch: '  ' })).toEqual({ branch: null });
    expect(startAnalysisSchema.safeParse({ branch: 'a..b' }).success).toBe(false);
  });
});

describe('running an analysis', () => {
  const SOURCE_FILE = ["import { readFile } from 'node:fs/promises';", '', '// Returns the larger of two numbers.', 'export function pick(a: number, b: number) {', '  if (a > b) {', '    return a;', '  }', '  return b;', '}', ''].join('\n');

  it('reads the archive, records every file with its outcome and stores the repository metrics', async () => {
    const { tenant, project } = await setup({ ignoredPaths: ['legacy/'] });
    source.archive = repositoryArchive([
      { path: '.gitignore', content: 'secret/\n!node_modules/\n' },
      { path: 'src/index.ts', content: SOURCE_FILE },
      { path: 'src/broken.ts', content: 'export function ( {\n' },
      { path: 'src/empty.ts', content: '' },
      { path: 'src/data.ts', content: Buffer.from([0x65, 0x78, 0x00, 0x01, 0x02]) },
      { path: 'node_modules/pkg/index.js', content: 'module.exports = 1;\n' },
      { path: 'secret/keys.ts', content: 'export const key = 1;\n' },
      { path: 'legacy/old.js', content: 'var a = 1;\n' },
      { path: 'docs/readme.md', content: '# Alpha\n' },
      { path: 'scripts/tool.py', content: 'def main():\n    return 1\n' },
      { path: 'lib/app.min.js', content: 'var a=1;\n' },
      { path: 'link.ts', type: 'symlink', linkTarget: '/etc/passwd' },
      { path: '../outside.ts', content: 'export const escaped = true;\n' },
    ]);
    const before = await archivesOnDisk();
    const started = await startAnalysis(tenant, project.id);

    expect(await processNextJob(WORKER, config())).toEqual({ analysisId: started.id, outcome: 'COMPLETED' });

    const analysis = await analysisRow(started.id);
    expect(analysis).toMatchObject({
      status: 'COMPLETED',
      branch: 'main',
      commitSha: COMMIT_SHA,
      totalFiles: 13,
      filesAnalyzed: 1,
      skippedFiles: 11,
      failedFiles: 1,
      linesOfCode: 7,
      errorCode: null,
      // Seven code lines are too few to normalize by: debt was evaluated, but no score is given.
      healthScore: null,
    });
    expect(analysis.debtEvaluatedAt).not.toBeNull();
    expect(await db.debtScore.findUniqueOrThrow({ where: { analysisId: started.id } })).toMatchObject({ status: 'INSUFFICIENT_DATA', insufficientReason: 'TOO_FEW_CODE_LINES', score: null });
    // Only the parsed file is checked for debt: `readFile` is imported and never used.
    expect((await db.analysisIssue.findMany({ where: { analysisId: started.id } })).map((issue) => [issue.ruleId, issue.filePath, issue.startLine, issue.symbolName])).toEqual([['dead-code/unused-import', 'src/index.ts', 1, 'readFile']]);
    expect(analysis.finishedAt).not.toBeNull();
    expect(analysis.durationMs).toBeGreaterThanOrEqual(0);
    expect(analysis.job).toMatchObject({ status: 'COMPLETED', attempts: 1, lockedBy: null, lockedAt: null, lastError: null });

    const files = await fileRows(started.id);
    expect(files.size).toBe(13);
    expect(files.get('src/index.ts')).toMatchObject({
      parserStatus: 'PARSED',
      language: 'typescript',
      totalLines: 9,
      blankLines: 1,
      codeLines: 7,
      commentLines: 1,
      functionCount: 1,
      classCount: 0,
      importCount: 1,
      exportCount: 1,
      maxComplexity: 2,
      totalComplexity: 2,
      averageComplexity: 2,
      maxParameterCount: 2,
      maxNestingDepth: 1,
      maxFunctionLength: 6,
      skipReason: null,
      errorMessage: null,
    });
    const broken = files.get('src/broken.ts');
    expect(broken).toMatchObject({ parserStatus: 'FAILED', language: 'typescript', skipReason: null, functionCount: null, maxComplexity: null });
    expect(broken?.errorMessage).toMatch(/^Syntax error/);
    const reasons = Object.fromEntries([...files].filter(([, file]) => file.parserStatus === 'SKIPPED').map(([filePath, file]) => [filePath, file.skipReason]));
    expect(reasons).toEqual({
      '.gitignore': 'UNSUPPORTED_EXTENSION',
      'docs/readme.md': 'UNSUPPORTED_EXTENSION',
      'src/empty.ts': 'EMPTY',
      'src/data.ts': 'BINARY',
      // The repository's own `!node_modules/` cannot bring the directory back.
      'node_modules/pkg/index.js': 'EXCLUDED_DIRECTORY',
      'secret/keys.ts': 'GITIGNORED',
      'legacy/old.js': 'USER_IGNORED',
      'scripts/tool.py': 'UNSUPPORTED_LANGUAGE',
      'lib/app.min.js': 'MINIFIED',
      'link.ts': 'SYMLINK',
      [`acme-alpha-0123abc/../outside.ts`]: 'UNSAFE_PATH',
    });
    // A language without a parser is counted, not measured.
    expect(files.get('scripts/tool.py')).toMatchObject({ language: 'python', totalLines: 2, codeLines: null, functionCount: null });
    // Nothing of an ignored, linked or unsafe entry is read.
    for (const untouched of ['secret/keys.ts', 'link.ts', 'acme-alpha-0123abc/../outside.ts', 'node_modules/pkg/index.js']) expect(files.get(untouched)?.totalLines).toBeNull();

    expect(analysis.summary).toMatchObject({ codeLines: 7, commentLines: 1, functionCount: 1, classCount: 0, importCount: 1, exportCount: 1, maxComplexity: 2, averageComplexity: 2, maxParameterCount: 2, unrecordedSkips: 0 });
    expect(analysis.summary?.skipReasons).toEqual({ UNSUPPORTED_EXTENSION: 2, EMPTY: 1, BINARY: 1, EXCLUDED_DIRECTORY: 1, GITIGNORED: 1, USER_IGNORED: 1, UNSUPPORTED_LANGUAGE: 1, MINIFIED: 1, SYMLINK: 1, UNSAFE_PATH: 1 });
    const languages = analysis.summary?.languages as { language: string; files: number; parsed: boolean }[];
    expect(languages.map((l) => [l.language, l.files, l.parsed]).sort()).toEqual([
      ['python', 1, false],
      ['typescript', 2, true],
    ]);

    // The repository was read anonymously (it is referenced by URL) and the archive of the pinned commit was removed.
    expect(source.calls.map((call) => [call.method, call.token, call.argument])).toEqual([
      ['getRepository', null, undefined],
      ['resolveCommit', null, 'main'],
      ['downloadArchive', null, COMMIT_SHA],
    ]);
    expect(await archivesOnDisk()).toBe(before);
    expect(await processNextJob(WORKER, config())).toBeNull();
  });

  it('exposes progress, file lists and dashboard figures from what was recorded', async () => {
    const { tenant, project } = await setup();
    source.archive = repositoryArchive([
      { path: 'src/index.ts', content: SOURCE_FILE },
      { path: 'src/broken.ts', content: 'export function ( {\n' },
      { path: 'README.md', content: '# Alpha\n' },
    ]);
    const { id } = await startAnalysis(tenant, project.id);
    expect(await getAnalysisProgress(tenant, id)).toMatchObject({ status: 'QUEUED', active: true, cancelRequested: false, totalFiles: null, analyzedFiles: null, elapsedMs: null, attempt: { number: 0, max: 3 }, error: null });
    await processNextJob(WORKER, config());

    expect(await getAnalysisProgress(tenant, id)).toMatchObject({ status: 'COMPLETED', active: false, commitSha: COMMIT_SHA, totalFiles: 3, analyzedFiles: 1, skippedFiles: 1, failedFiles: 1, attempt: { number: 1, max: 3 }, error: null });
    expect((await listAnalysisFiles(tenant, id)).files.map((f) => f.filePath)).toEqual(['README.md', 'src/broken.ts', 'src/index.ts']);
    expect((await listAnalysisFiles(tenant, id, { filter: 'parsed' })).files.map((f) => f.filePath)).toEqual(['src/index.ts']);
    expect((await listAnalysisFiles(tenant, id, { filter: 'failed' })).total).toBe(1);
    expect(await listAnalysisFiles(tenant, id, { filter: 'skipped', query: 'READ', page: 99 })).toMatchObject({ total: 1, page: 1, pageCount: 1 });

    expect(await getAnalysisActivity(tenant)).toMatchObject({ total: 1, completed: 1, failed: 0, inProgress: 0, analyzedFiles: 1, codeLines: 7, analyzedProjects: 1, latest: { id, status: 'COMPLETED' } });
    // The dashboard counts the one finding, and gives no score for seven lines of code.
    const dashboard = await getDashboardData(tenant, { range: '30d' });
    expect([dashboard.hasCompletedAnalysis, dashboard.current.score, dashboard.current.totalIssues]).toEqual([true, null, 1]);
    expect(dashboard.recentAnalyses).toMatchObject([{ id, status: 'COMPLETED', filesAnalyzed: 1 }]);
  });

  it('keeps only a limited number of skipped files as rows but counts all of them', async () => {
    const { tenant, project } = await setup();
    source.archive = repositoryArchive([{ path: 'src/index.ts', content: SOURCE_FILE }, ...Array.from({ length: 5 }, (_, i) => ({ path: `docs/page-${i}.md`, content: '# Page\n' }))]);
    const { id } = await startAnalysis(tenant, project.id);
    const base = config();
    await processNextJob(WORKER, { ...base, batchSize: 2, limits: { ...base.limits, maxRecordedSkips: 2 } });

    const analysis = await analysisRow(id);
    expect(analysis).toMatchObject({ status: 'COMPLETED', totalFiles: 6, filesAnalyzed: 1, skippedFiles: 5 });
    expect(analysis.summary).toMatchObject({ unrecordedSkips: 3, skipReasons: { UNSUPPORTED_EXTENSION: 5 } });
    expect(await db.analysisFile.count({ where: { analysisId: id } })).toBe(3);
  });

  it('skips parseable files over the file limit instead of failing', async () => {
    const { tenant, project } = await setup();
    source.archive = repositoryArchive(['a', 'b', 'c'].map((name) => ({ path: `src/${name}.ts`, content: SOURCE_FILE })));
    const { id } = await startAnalysis(tenant, project.id);
    const base = config();
    await processNextJob(WORKER, { ...base, limits: { ...base.limits, maxAnalyzedFiles: 2, maxFileBytes: 1024 } });

    expect(await analysisRow(id)).toMatchObject({ status: 'COMPLETED', filesAnalyzed: 2, skippedFiles: 1 });
    expect((await fileRows(id)).get('src/c.ts')).toMatchObject({ parserStatus: 'SKIPPED', skipReason: 'FILE_LIMIT' });
  });
});

describe('failures and retries', () => {
  it('fails at once on a permanent error and records a user-safe reason', async () => {
    const { tenant, project } = await setup();
    source.failures.resolveCommit = [new GitHubError('not_found', 404)];
    const { id } = await startAnalysis(tenant, project.id, { branch: 'gone' });

    expect((await processNextJob(WORKER, config()))?.outcome).toBe('FAILED');
    const analysis = await analysisRow(id);
    expect(analysis).toMatchObject({ status: 'FAILED', errorCode: 'BRANCH_NOT_FOUND', errorMessage: 'The branch to analyze does not exist in the repository.', commitSha: null });
    expect(analysis.finishedAt).not.toBeNull();
    expect(analysis.job).toMatchObject({ status: 'FAILED', attempts: 1, lockedBy: null });
    expect(await getAnalysisProgress(tenant, id)).toMatchObject({ active: false, error: { code: 'BRANCH_NOT_FOUND' } });
    expect(await processNextJob(WORKER, config())).toBeNull();
  });

  it.each([
    ['a missing repository', 'getRepository', new GitHubError('not_found', 404), 'REPOSITORY_NOT_FOUND'],
    ['denied access', 'getRepository', new GitHubError('forbidden', 403), 'REPOSITORY_ACCESS_DENIED'],
    ['an empty repository', 'resolveCommit', new GitHubError('unexpected', 409), 'EMPTY_REPOSITORY'],
  ] as const)('classifies %s as permanent', async (_name, method, error, code) => {
    const { tenant, project } = await setup();
    source.failures[method] = [error];
    const { id } = await startAnalysis(tenant, project.id);
    expect((await processNextJob(WORKER, config()))?.outcome).toBe('FAILED');
    expect(await analysisRow(id)).toMatchObject({ status: 'FAILED', errorCode: code });
  });

  it('puts the job back in the queue after a transient error and completes on the next attempt', async () => {
    const { tenant, project } = await setup();
    source.failures.downloadArchive = [new GitHubError('network', null)];
    const { id } = await startAnalysis(tenant, project.id);

    expect((await processNextJob(WORKER, config()))?.outcome).toBe('REQUEUED');
    const waiting = await analysisRow(id);
    expect(waiting).toMatchObject({ status: 'QUEUED', startedAt: null, errorCode: null, totalFiles: null });
    expect(waiting.job).toMatchObject({ status: 'QUEUED', attempts: 1, lockedBy: null, lastError: 'GITHUB_UNAVAILABLE (transient)' });
    expect(waiting.job?.runAfter.getTime()).toBeGreaterThan(Date.now());
    // The retry waits for its backoff: nothing is runnable yet.
    expect(await processNextJob(WORKER, config())).toBeNull();

    await makeJobRunnable(id);
    expect((await processNextJob(WORKER, config()))?.outcome).toBe('COMPLETED');
    const done = await analysisRow(id);
    expect(done).toMatchObject({ status: 'COMPLETED', filesAnalyzed: 1 });
    expect(done.job).toMatchObject({ status: 'COMPLETED', attempts: 2 });
  });

  it('fails once the attempts are used up', async () => {
    const { tenant, project } = await setup();
    source.failures.resolveCommit = [new GitHubError('network', null), new GitHubError('unexpected', 502), new GitHubError('network', null)];
    const { id } = await startAnalysis(tenant, project.id);

    const outcomes: (string | undefined)[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await makeJobRunnable(id);
      outcomes.push((await processNextJob(WORKER, config()))?.outcome);
    }
    expect(outcomes).toEqual(['REQUEUED', 'REQUEUED', 'FAILED']);
    const analysis = await analysisRow(id);
    expect(analysis).toMatchObject({ status: 'FAILED', errorCode: 'GITHUB_UNAVAILABLE' });
    expect(analysis.job).toMatchObject({ status: 'FAILED', attempts: 3 });
  });

  it('does not wait out a rate limit that resets too far in the future', async () => {
    const { tenant, project } = await setup();
    source.failures.getRepository = [new GitHubError('rate_limited', 403, new Date(Date.now() + 60 * 60_000))];
    const { id } = await startAnalysis(tenant, project.id);
    expect((await processNextJob(WORKER, config()))?.outcome).toBe('FAILED');
    expect(await analysisRow(id)).toMatchObject({ status: 'FAILED', errorCode: 'RATE_LIMITED' });
  });

  it('waits until a rate limit resets when that is soon', async () => {
    const { tenant, project } = await setup();
    const resetAt = new Date(Date.now() + 5 * 60_000);
    source.failures.getRepository = [new GitHubError('rate_limited', 403, resetAt)];
    const { id } = await startAnalysis(tenant, project.id);
    expect((await processNextJob(WORKER, config()))?.outcome).toBe('REQUEUED');
    const job = (await analysisRow(id)).job;
    expect(Math.abs((job?.runAfter.getTime() ?? 0) - resetAt.getTime())).toBeLessThan(5_000);
  });

  it('rejects archives that are too large or unreadable without retrying', async () => {
    const { tenant, project } = await setup();
    const base = config();

    const large = await startAnalysis(tenant, project.id);
    expect((await processNextJob(WORKER, { ...base, limits: { ...base.limits, maxArchiveBytes: 64 } }))?.outcome).toBe('FAILED');
    expect(await analysisRow(large.id)).toMatchObject({ status: 'FAILED', errorCode: 'ARCHIVE_TOO_LARGE' });

    source.archive = Buffer.from('this is not a gzip stream');
    const notGzip = await startAnalysis(tenant, project.id);
    expect((await processNextJob(WORKER, base))?.outcome).toBe('FAILED');
    expect(await analysisRow(notGzip.id)).toMatchObject({ status: 'FAILED', errorCode: 'ARCHIVE_INVALID' });

    source.archive = gzipSync(Buffer.alloc(1024, 'x'));
    const notTar = await startAnalysis(tenant, project.id);
    expect((await processNextJob(WORKER, base))?.outcome).toBe('FAILED');
    expect(await analysisRow(notTar.id)).toMatchObject({ status: 'FAILED', errorCode: 'ARCHIVE_INVALID' });

    source.archive = repositoryArchive(Array.from({ length: 6 }, (_, i) => ({ path: `src/file-${i}.ts`, content: 'export {};\n' })));
    const tooMany = await startAnalysis(tenant, project.id);
    expect((await processNextJob(WORKER, { ...base, limits: { ...base.limits, maxArchiveEntries: 4 } }))?.outcome).toBe('FAILED');
    expect(await analysisRow(tooMany.id)).toMatchObject({ status: 'FAILED', errorCode: 'TOO_MANY_FILES' });
    expect(await db.analysisFile.count()).toBe(0);
  });

  it('stops an analysis that exceeds the time limit', async () => {
    const { tenant, project } = await setup();
    source.duringDownload = () => sleep(250);
    const { id } = await startAnalysis(tenant, project.id);

    expect((await processNextJob(WORKER, config({ timeoutMs: 60 })))?.outcome).toBe('TIMED_OUT');
    const analysis = await analysisRow(id);
    expect(analysis).toMatchObject({ status: 'TIMED_OUT', errorCode: 'TIMED_OUT' });
    expect(analysis.job).toMatchObject({ status: 'FAILED', lockedBy: null });
    expect(await getAnalysisActivity(tenant)).toMatchObject({ failed: 1, completed: 0 });
  });

  it('starts a new analysis when a failed one is retried', async () => {
    const { tenant, project } = await setup();
    source.failures.resolveCommit = [new GitHubError('not_found', 404)];
    const failed = await startAnalysis(tenant, project.id, { branch: 'feature/x' });
    await processNextJob(WORKER, config());

    const retried = await retryAnalysis(tenant, failed.id);
    expect(await analysisRow(retried.id)).toMatchObject({ number: 2, status: 'QUEUED', branch: 'feature/x', retryOfId: failed.id });
    expect((await processNextJob(WORKER, config()))?.outcome).toBe('COMPLETED');
    expect((await getAnalysis(tenant, retried.id)).retryOf).toEqual({ id: failed.id, number: 1 });
    // The failed analysis keeps its own record, and a completed one cannot be retried.
    expect(await analysisRow(failed.id)).toMatchObject({ status: 'FAILED', errorCode: 'BRANCH_NOT_FOUND' });
    await expect(retryAnalysis(tenant, retried.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('cancelling an analysis', () => {
  it('cancels a queued analysis at once, so no worker picks it up', async () => {
    const { tenant, project } = await setup();
    const { id } = await startAnalysis(tenant, project.id);

    expect(await cancelAnalysis(tenant, id)).toEqual({ projectId: project.id, state: 'CANCELLED' });
    const analysis = await analysisRow(id);
    expect(analysis).toMatchObject({ status: 'CANCELLED', errorCode: null });
    expect(analysis.job).toMatchObject({ status: 'CANCELLED' });
    expect(await processNextJob(WORKER, config())).toBeNull();
    expect(source.calls).toEqual([]);
    await expect(cancelAnalysis(tenant, id)).rejects.toMatchObject({ code: 'CONFLICT' });
    // The project is free again.
    await expect(startAnalysis(tenant, project.id)).resolves.toMatchObject({ number: 2 });
  });

  it('stops a running analysis at its next step and discards nothing silently', async () => {
    const { tenant, project } = await setup();
    const { id } = await startAnalysis(tenant, project.id);
    let cancellation: Awaited<ReturnType<typeof cancelAnalysis>> | null = null;
    source.duringDownload = async () => {
      cancellation = await cancelAnalysis(tenant, id);
      expect(await getAnalysisProgress(tenant, id)).toMatchObject({ status: 'FETCHING', active: true, cancelRequested: true });
    };

    expect((await processNextJob(WORKER, config()))?.outcome).toBe('CANCELLED');
    expect(cancellation).toEqual({ projectId: project.id, state: 'CANCELLING' });
    const analysis = await analysisRow(id);
    expect(analysis).toMatchObject({ status: 'CANCELLED', errorCode: null, summary: null });
    expect(analysis.finishedAt).not.toBeNull();
    expect(analysis.job).toMatchObject({ status: 'CANCELLED', lockedBy: null, lastError: 'Cancelled by a user.' });
    expect(await db.analysisFile.count({ where: { analysisId: id } })).toBe(0);
  });

  it('cancels at once when the worker of a running analysis has died', async () => {
    const { tenant, project } = await setup();
    const { id } = await startAnalysis(tenant, project.id);
    await claimNextJob('dead-worker');
    await db.analysis.update({ where: { id }, data: { status: 'PARSING' } });
    await db.$executeRaw`UPDATE analysis_jobs SET locked_at = now() - interval '10 minutes' WHERE analysis_id = ${id}`;

    expect((await cancelAnalysis(tenant, id)).state).toBe('CANCELLED');
    expect(await analysisRow(id)).toMatchObject({ status: 'CANCELLED', job: { status: 'CANCELLED', lockedBy: null } });
  });
});

describe('job queue', () => {
  it('hands a job to exactly one worker', async () => {
    const { tenant, project } = await setup();
    await startAnalysis(tenant, project.id);
    const claims = await Promise.all(['w1', 'w2', 'w3', 'w4'].map((worker) => claimNextJob(worker)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await db.analysisJob.count({ where: { status: 'RUNNING', attempts: 1 } })).toBe(1);
  });

  it('runs jobs oldest first', async () => {
    const { tenant, project } = await setup();
    const other = await createProject(tenant, { name: 'Beta', repositoryUrl: 'https://github.com/acme/beta' });
    const first = await startAnalysis(tenant, project.id);
    await db.analysisJob.update({ where: { analysisId: first.id }, data: { runAfter: new Date(Date.now() - 60_000) } });
    const second = await startAnalysis(tenant, other.id);
    expect([(await processNextJob(WORKER, config()))?.analysisId, (await processNextJob(WORKER, config()))?.analysisId]).toEqual([first.id, second.id]);
  });

  it('requeues the job of a dead worker and ignores whatever that worker does afterwards', async () => {
    const { tenant, project } = await setup();
    const { id } = await startAnalysis(tenant, project.id);
    const job = await claimNextJob('dead-worker');
    if (!job) throw new Error('expected a job');
    await db.analysis.update({ where: { id }, data: { status: 'PARSING', totalFiles: 10, filesAnalyzed: 4 } });
    await db.analysisFile.create({ data: { analysisId: id, filePath: 'src/partial.ts', parserStatus: 'PARSED', fileSize: 10 } });

    // A live lock is left alone.
    expect(await recoverStaleJobs(90_000)).toEqual({ requeued: 0, failed: 0 });
    await db.$executeRaw`UPDATE analysis_jobs SET locked_at = now() - interval '10 minutes' WHERE id = ${job.id}`;
    expect(await recoverStaleJobs(90_000)).toEqual({ requeued: 1, failed: 0 });

    expect(await analysisRow(id)).toMatchObject({ status: 'QUEUED', totalFiles: null, filesAnalyzed: null, job: { status: 'QUEUED', lockedBy: null, lastError: 'Worker stopped sending heartbeats.' } });
    expect(await db.analysisFile.count({ where: { analysisId: id } })).toBe(0);
    // The dead worker comes back: it no longer owns the job and cannot write.
    expect(await asSystem(() => heartbeatJob(job.id, 'dead-worker'))).toBe(false);
    expect(await finishJob(db, job, 'dead-worker', 'COMPLETED')).toBe(false);

    expect((await processNextJob(WORKER, config()))?.outcome).toBe('COMPLETED');
    expect(await analysisRow(id)).toMatchObject({ status: 'COMPLETED', job: { attempts: 2 } });
  });

  it('fails the analysis of a dead worker when no attempts are left', async () => {
    const { tenant, project } = await setup();
    const { id } = await startAnalysis(tenant, project.id);
    await claimNextJob('dead-worker');
    await db.analysis.update({ where: { id }, data: { status: 'PARSING' } });
    await db.$executeRaw`UPDATE analysis_jobs SET locked_at = now() - interval '10 minutes', attempts = max_attempts WHERE analysis_id = ${id}`;

    expect(await recoverStaleJobs(90_000)).toEqual({ requeued: 0, failed: 1 });
    expect(await analysisRow(id)).toMatchObject({ status: 'FAILED', errorCode: 'WORKER_LOST', job: { status: 'FAILED', lockedBy: null } });
  });

  it('writes nothing more once another worker has taken the job over', async () => {
    const { tenant, project } = await setup();
    const { id } = await startAnalysis(tenant, project.id);
    source.duringDownload = async () => {
      await db.analysisJob.update({ where: { analysisId: id }, data: { lockedBy: 'another-worker' } });
      await sleep(60);
    };

    expect((await processNextJob(WORKER, config()))?.outcome).toBe('LOST');
    const analysis = await analysisRow(id);
    expect(analysis).toMatchObject({ status: 'FETCHING', finishedAt: null, summary: null });
    expect(analysis.job).toMatchObject({ status: 'RUNNING', lockedBy: 'another-worker' });
    expect(await db.analysisFile.count({ where: { analysisId: id } })).toBe(0);
  });
});

describe('analysis isolation and authorization', () => {
  it('treats analyses of another organization as not found', async () => {
    const { tenant, project } = await setup();
    const stranger = await signUp('Bob', 'bob@example.com');
    const { id } = await startAnalysis(tenant, project.id);

    await expect(startAnalysis(stranger.tenant, project.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const attempts = [
      () => getAnalysis(stranger.tenant, id),
      () => getAnalysisProgress(stranger.tenant, id),
      () => listAnalysisFiles(stranger.tenant, id),
      () => cancelAnalysis(stranger.tenant, id),
      () => retryAnalysis(stranger.tenant, id),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await analysisRow(id)).toMatchObject({ status: 'QUEUED', cancelRequestedAt: null });
    expect(await getAnalysisActivity(stranger.tenant)).toMatchObject({ total: 0, latest: null });
  });

  it('lets every member run, cancel and retry analyses', async () => {
    const { tenant, organization, project } = await setup();
    const colleague = await signUp('Bob', 'bob@example.com');
    const member = (await addMember(organization.id, colleague.user.id, 'MEMBER')).tenant;

    const { id } = await startAnalysis(member, project.id);
    expect(await analysisRow(id)).toMatchObject({ triggeredById: colleague.user.id, organizationId: tenant.organizationId });
    expect((await cancelAnalysis(member, id)).state).toBe('CANCELLED');
    await expect(retryAnalysis(member, id)).resolves.toMatchObject({ number: 2 });
  });

  it('never reads a repository through another organization', async () => {
    const { tenant, project } = await setup();
    const stranger = await signUp('Bob', 'bob@example.com');
    const foreign = await createProject(stranger.tenant, { name: 'Foreign', repositoryUrl: 'https://github.com/other/secret' });
    const { id } = await startAnalysis(tenant, project.id);
    // A tampered job row that points an analysis at a repository of another organization.
    const foreignRepository = await db.repository.findFirstOrThrow({ where: { organizationId: stranger.organization.id, project: { id: foreign.id } } });
    await db.analysis.update({ where: { id }, data: { repositoryId: foreignRepository.id } });

    expect((await processNextJob(WORKER, config()))?.outcome).toBe('FAILED');
    expect(await analysisRow(id)).toMatchObject({ status: 'FAILED', errorCode: 'REPOSITORY_MISSING' });
    expect(source.calls).toEqual([]);
  });
});

describe('analysis engine', () => {
  const collect = async (bytes: Buffer, options: Partial<Parameters<typeof readTar>[1]> = {}) => {
    const entries: TarEntry[] = [];
    const chunks = (async function* () {
      for (let offset = 0; offset < bytes.length; offset += 100) yield bytes.subarray(offset, offset + 100);
    })();
    for await (const entry of readTar(chunks, { select: () => true, maxContentBytes: 1024, maxTotalBytes: 1024 * 1024, maxEntries: 100, ...options })) entries.push(entry);
    return entries;
  };

  it('reads tar entries without following links and buffers only what was selected', async () => {
    const archive = tar([
      { path: 'root/', type: 'directory' },
      { path: 'root/a.ts', content: 'a'.repeat(600) },
      { path: 'root/big.ts', content: 'b'.repeat(2_000) },
      { path: 'root/link', type: 'symlink', linkTarget: '../../etc/passwd' },
      { path: 'root/c.ts', content: 'c' },
    ]);
    const entries = await collect(archive, { select: (header) => header.path !== 'root/c.ts' });
    expect(entries.map((e) => [e.path, e.type, e.size, e.content?.length ?? null])).toEqual([
      ['root/', 'directory', 0, null],
      ['root/a.ts', 'file', 600, 600],
      ['root/big.ts', 'file', 2_000, null], // over maxContentBytes
      ['root/link', 'symlink', 0, null],
      ['root/c.ts', 'file', 1, null], // not selected
    ]);
  });

  it('enforces the entry and size limits of an archive', async () => {
    const archive = tar(Array.from({ length: 5 }, (_, i) => ({ path: `root/${i}.ts`, content: 'x'.repeat(900) })));
    await expect(collect(archive, { maxEntries: 3 })).rejects.toMatchObject({ limit: 'TOO_MANY_ENTRIES' });
    await expect(collect(archive, { maxTotalBytes: 2_000 })).rejects.toBeInstanceOf(ArchiveLimitError);
    await expect(collect(archive.subarray(0, 700))).rejects.toMatchObject({ name: 'ArchiveFormatError' });
  });

  it('counts every export form once, including exported function declarations', () => {
    const exported = (content: string) => analyzeFile({ path: 'src/sample.ts', language: 'typescript', content: Buffer.from(content) }).exportCount;
    expect(exported('export function a() {}\n')).toBe(1);
    expect(exported('export default function () {}\n')).toBe(1);
    expect(exported('export async function* a() {}\n')).toBe(1);
    expect(exported('export const a = () => 1;\n')).toBe(1);
    expect(exported('export class A {}\nexport interface B {}\nexport type C = string;\n')).toBe(3);
    expect(exported('const a = 1;\nexport { a };\nexport * from "./b";\nexport default a;\n')).toBe(3);
    expect(exported('function a() {}\nclass B { method() {} }\n')).toBe(0);
    expect(analyzeFile({ path: 'lib/sample.cjs', language: 'javascript', content: Buffer.from('module.exports = {};\nexports.a = 1;\n') }).exportCount).toBe(2);
  });

  it('applies ignore rules in order: .gitignore, default directories, then project settings', () => {
    const matcher = buildIgnoreMatcher({
      gitignores: new Map([
        ['.gitignore', '*.log\n!keep.log\n!dist/\n'],
        ['packages/api/.gitignore', 'tmp/\n'],
      ]),
      userPatterns: ['!vendor/', 'fixtures/'],
    });
    expect(matcher.ignoredBy('debug.log')).toBe('GITIGNORE');
    expect(matcher.ignoredBy('keep.log')).toBeNull();
    expect(matcher.ignoredBy('packages/api/tmp/cache.ts')).toBe('GITIGNORE');
    expect(matcher.ignoredBy('packages/web/tmp/cache.ts')).toBeNull();
    expect(matcher.ignoredBy('dist/bundle.js')).toBe('DEFAULT');
    expect(matcher.ignoredBy('src/node_modules/x/index.js')).toBe('DEFAULT');
    expect(matcher.ignoredBy('vendor/lib.js')).toBeNull();
    expect(matcher.ignoredBy('tests/fixtures/sample.ts')).toBe('USER');
    expect(matcher.ignoredBy('src/app.ts')).toBeNull();
  });
});
