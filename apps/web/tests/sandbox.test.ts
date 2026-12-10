import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

import { afterEach, describe, expect, it } from 'vitest';

import { SANDBOX_ENVIRONMENT, sandboxArguments } from '@/server/analysis/sandbox/runner';
import { analyzeInSandbox, containerArguments, SANDBOX_ENTRY } from '@/server/analysis/sandbox/runner';
import { analysisConfig } from '@/server/analysis/config';
import { tar } from './analysis-fixtures';
import { gzipSync } from 'node:zlib';

/*
 * The analysis sandbox policy (sandbox/runner.ts), tested against the operations it must deny.
 * The probe runs with exactly the arguments and environment the worker uses for the real child.
 */

const PROBE = fileURLToPath(new URL('./fixtures/sandbox-probe.mjs', import.meta.url));
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function probe(): Promise<Record<string, unknown>> {
  const dir = await mkdtemp(path.join(tmpdir(), 'cdr-sandbox-test-'));
  dirs.push(dir);
  const granted = path.join(dir, 'granted.txt');
  const secret = path.join(dir, '.env');
  const target = path.join(dir, 'written.txt');
  await writeFile(granted, 'archive stand-in');
  await writeFile(secret, 'DATABASE_URL=postgres://secret');

  const child = spawn(process.execPath, sandboxArguments(PROBE, [granted]), { env: SANDBOX_ENVIRONMENT, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    child.once('message', (message) => {
      resolve(message as Record<string, unknown>);
      child.kill('SIGKILL');
    });
    child.once('error', reject);
    child.send({ granted, secret, target });
  }).finally(async () => {
    expect(await readFile(granted, 'utf8')).toBe('archive stand-in');
  });
}

describe('analysis sandbox policy', () => {
  it('starts with no application environment: no database, key or account reaches the child', async () => {
    const report = await probe();
    // macOS adds one platform variable to every process; nothing the application set is present.
    const keys = (report.environmentKeys as string[]).filter((key) => key !== '__CF_USER_TEXT_ENCODING');
    expect(keys).toEqual([]);
  });

  it('reads only the granted archive, never another file of the same directory', async () => {
    const report = (await probe()) as { granted: { ok: boolean }; secret: { ok: boolean; code: string } };
    expect(report.granted.ok).toBe(true);
    expect(report.secret).toEqual({ ok: false, code: 'ERR_ACCESS_DENIED' });
  });

  it('cannot write files', async () => {
    const report = (await probe()) as { write: { ok: boolean; code: string } };
    expect(report.write).toEqual({ ok: false, code: 'ERR_ACCESS_DENIED' });
  });

  it('cannot start other processes', async () => {
    const report = (await probe()) as { spawn: { ok: boolean; code: string } };
    expect(report.spawn).toEqual({ ok: false, code: 'ERR_ACCESS_DENIED' });
  });

  it('refuses an archive that is not a tar.gz with the user-facing archive error, not a crash', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cdr-sandbox-test-'));
    dirs.push(dir);
    const archive = path.join(dir, 'not-an-archive.tar.gz');
    await writeFile(archive, 'this is not gzip');
    await expect(
      analyzeInSandbox(
        { archive, ignoredPaths: [], limits: analysisConfig().limits, batchSize: 10, ruleSettings: {} },
        { signal: new AbortController().signal, onProgress: async () => undefined },
      ),
    ).rejects.toMatchObject({ code: 'ARCHIVE_INVALID' });
  });

  it('analyzes a valid archive and reports the same metrics as its files', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cdr-sandbox-test-'));
    dirs.push(dir);
    const archive = path.join(dir, 'repo.tar.gz');
    await writeFile(archive, gzipSync(tar([{ path: 'acme-0123/src/index.ts', content: 'export const answer = 42;\n' }])));
    const files: string[] = [];
    const result = await analyzeInSandbox(
      { archive, ignoredPaths: [], limits: analysisConfig().limits, batchSize: 10, ruleSettings: {} },
      {
        signal: new AbortController().signal,
        onProgress: async (message) => {
          if (message.t === 'batch') files.push(...message.files.map((file) => file.path));
        },
      },
    );
    expect(files).toEqual(['src/index.ts']);
    expect(result.metrics.totalFiles).toBe(1);
    expect(result.unrecordedSkips).toBe(0);
  });

  it('analyzes the same archive over the stdio transport (the container protocol)', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cdr-sandbox-test-'));
    dirs.push(dir);
    const archive = path.join(dir, 'repo.tar.gz');
    await writeFile(archive, gzipSync(tar([{ path: 'acme-0123/src/index.ts', content: 'export const answer = 42;\n' }])));
    const files: string[] = [];
    const result = await analyzeInSandbox(
      { archive, ignoredPaths: [], limits: analysisConfig().limits, batchSize: 10, ruleSettings: {} },
      {
        mode: 'stdio',
        signal: new AbortController().signal,
        onProgress: async (message) => {
          if (message.t === 'batch') files.push(...message.files.map((file) => file.path));
        },
      },
    );
    expect(files).toEqual(['src/index.ts']);
    expect(result.metrics.totalFiles).toBe(1);
  });

  it('runs the container with no network, a read-only root, no capabilities and only the archive folder mounted', () => {
    const args = containerArguments('cdr-analysis-sandbox:latest', '/var/tmp/cdr-analysis/job/repo.tar.gz');
    expect(args.slice(0, 3)).toEqual(['run', '--rm', '-i']);
    expect(args).toEqual(expect.arrayContaining(['--network', 'none', '--read-only', '--cap-drop', 'ALL', '--user', '10001:10001']));
    expect(args).toEqual(expect.arrayContaining(['-v', '/var/tmp/cdr-analysis/job:/work:ro']));
    expect(args).not.toContain('--privileged');
    expect(args).not.toContain('host');
    // The image's node runs the child with the same permission model, reading only the mounted archive.
    expect(args).toContain('--permission');
    expect(args).toContain('--allow-fs-read=/work/repo.tar.gz');
    expect(args[args.indexOf('cdr-analysis-sandbox:latest') + 1]).toBe('node');
  });

  it('is killed when the analysis is aborted', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cdr-sandbox-test-'));
    dirs.push(dir);
    const archive = path.join(dir, 'repo.tar.gz');
    await writeFile(archive, gzipSync(tar([{ path: 'acme-0123/a.ts', content: 'export const a = 1;\n' }])));
    const controller = new AbortController();
    const reason = new Error('stopped by the orchestrator');
    const run = analyzeInSandbox(
      { archive, ignoredPaths: [], limits: analysisConfig().limits, batchSize: 10, ruleSettings: {} },
      {
        signal: controller.signal,
        onProgress: async () => {
          controller.abort(reason);
          throw reason;
        },
      },
    );
    await expect(run).rejects.toBe(reason);
    expect(SANDBOX_ENTRY.endsWith('analysis-child.mjs')).toBe(true);
  });
});
