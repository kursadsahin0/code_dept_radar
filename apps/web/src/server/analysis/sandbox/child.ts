/*
 * Sandboxed analysis process. This file is the entry point of the bundle built by
 * scripts/build-sandbox.mjs; the worker starts it through runner.ts, with an empty environment and
 * the permission model of Node.js (see sandbox/runner.ts for what is granted).
 *
 * Everything that reads repository bytes runs here: the archive is read, its entries are
 * discovered, files are parsed and measured, and debt rules run over the syntax-tree facts. The
 * results go back to the worker as messages. This process imports no web application code, no
 * database client and no secret, and it is never given a file other than the archive it analyzes.
 */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

import {
  analyzeFile,
  ArchiveFormatError,
  ArchiveLimitError,
  buildIgnoreMatcher,
  createDebtDetector,
  DEBT_RULES,
  discoverEntry,
  filterFiles,
  isGitignorePath,
  MAX_IGNORE_FILE_BYTES,
  MetricsCollector,
  planCandidates,
  readTar,
  skippedFile,
  type DebtReport,
  type DiscoveredFile,
  type FilePlan,
  type FileResult,
  type LanguageId,
} from '@cdr/analysis-engine';

import type { SandboxCounts, SandboxMessage, SandboxStart } from './protocol';

type Detector = ReturnType<typeof createDebtDetector>;

/*
 * Two transports, same messages: the IPC channel when the worker forks this process, or JSON lines
 * on stdin/stdout when it runs in a container (where stdout is the only channel out). Logs go to
 * stderr in both cases, so stdout carries nothing but protocol messages.
 */

/** Sends one message and waits until it has left this process, so a slow worker slows this one down. */
function send(message: SandboxMessage): Promise<void> {
  return new Promise((resolve, reject) => {
    if (process.send) {
      process.send(message, (error) => (error ? reject(error) : resolve()));
      return;
    }
    process.stdout.write(`${JSON.stringify(message)}\n`, (error) => (error ? reject(error) : resolve()));
  });
}

function openArchive(file: string): AsyncIterable<Uint8Array> {
  const input = createReadStream(file);
  const gunzip = createGunzip();
  input.on('error', (error) => gunzip.destroy(error));
  gunzip.on('close', () => input.destroy());
  input.pipe(gunzip);
  return gunzip;
}

/** File discovery over the archive: every file header, plus the content of .gitignore files. */
async function discoverFiles(archive: string, start: SandboxStart) {
  const files: DiscoveredFile[] = [];
  const gitignores = new Map<string, string>();
  const seen = new Set<string>();
  const entries = readTar(openArchive(archive), {
    select: (header) => {
      const file = discoverEntry(header);
      return Boolean(file?.safe && file.kind === 'file' && isGitignorePath(file.path));
    },
    maxContentBytes: MAX_IGNORE_FILE_BYTES,
    maxTotalBytes: start.limits.maxExtractedBytes,
    maxEntries: start.limits.maxArchiveEntries,
  });
  for await (const entry of entries) {
    const file = discoverEntry(entry);
    // The same path twice in one archive: the first entry wins.
    if (!file || seen.has(file.path)) continue;
    seen.add(file.path);
    files.push(file);
    if (entry.content && file.safe) gitignores.set(file.path, entry.content.toString('utf8'));
  }
  return { files, gitignores };
}

/**
 * The debt detector of this run: rules already fail one by one inside the engine, and should the
 * engine itself fail, the analysis still completes with every rule reported as failed (no score).
 */
function createSafeDetector(settings: SandboxStart['ruleSettings']) {
  let error: string | null = null;
  let detector: Detector | null = null;
  const guarded = <T,>(action: () => T): T | null => {
    if (error) return null;
    try {
      return action();
    } catch (cause) {
      error = describe(cause);
      console.error('[sandbox] debt detection failed:', error);
      return null;
    }
  };
  detector = guarded(() => createDebtDetector({ settings }));
  return {
    add(file: FileResult): void {
      if (file.status !== 'PARSED' || !file.facts || !file.language) return;
      const { facts, language } = file;
      guarded(() => detector?.addFile({ path: file.path, language, totalLines: file.totalLines ?? 0, codeLines: file.codeLines ?? 0, functionCount: file.functionCount ?? 0, totalComplexity: file.totalComplexity ?? 0, facts }));
    },
    finish(): DebtReport {
      const report = guarded(() => detector?.finish() ?? null);
      if (report) return report;
      return { issues: [], rules: DEBT_RULES.map((rule) => ({ ruleId: rule.id, ruleVersion: rule.version, status: 'FAILED', issues: 0, suppressed: 0, dropped: 0, errorMessage: error ?? 'Debt detection did not run.', thresholds: {}, severityOverride: null })) };
    },
  };
}

/** Name and message only, as the worker logs them: no stack traces. */
function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 300);
  return 'Unknown error';
}

/** Classifies a failure for the worker. Archive problems are user-facing; anything else is internal. */
function classify(error: unknown): SandboxMessage {
  if (error instanceof ArchiveLimitError) return { t: 'failed', kind: 'ARCHIVE_LIMIT', limit: error.limit === 'TOO_MANY_ENTRIES' ? 'TOO_MANY_ENTRIES' : 'OTHER' };
  if (error instanceof ArchiveFormatError) return { t: 'failed', kind: 'ARCHIVE_FORMAT' };
  // zlib reports corrupt or truncated gzip data with Z_* codes.
  if (typeof error === 'object' && error !== null && 'code' in error && /^Z_/.test(String((error as { code: unknown }).code))) return { t: 'failed', kind: 'ARCHIVE_FORMAT' };
  console.error('[sandbox] analysis failed:', describe(error));
  return { t: 'failed', kind: 'INTERNAL' };
}

/** The whole analysis of one archive, sending its progress as it goes. */
async function analyze(start: SandboxStart): Promise<void> {
  const collector = new MetricsCollector();
  const debt = createSafeDetector(start.ruleSettings);
  let batch: FileResult[] = [];
  let recordedSkips = 0;
  let unrecordedSkips = 0;

  const flush = async () => {
    if (batch.length === 0) return;
    const counts: SandboxCounts = collector.counts();
    await send({ t: 'batch', files: batch, counts });
    batch = [];
  };
  const record = async (file: FileResult) => {
    collector.add(file);
    debt.add(file);
    if (file.status === 'SKIPPED' && (recordedSkips += 1) > start.limits.maxRecordedSkips) unrecordedSkips += 1;
    else batch.push(file.facts ? { ...file, facts: null } : file);
    if (batch.length >= start.batchSize) await flush();
  };

  await send({ t: 'stage', stage: 'DISCOVERING_FILES' });
  const { files, gitignores } = await discoverFiles(start.archive, start);
  const matcher = buildIgnoreMatcher({ gitignores, userPatterns: start.ignoredPaths });
  const { candidates, skipped } = filterFiles(files, matcher);

  await send({ t: 'stage', stage: 'DETECTING_LANGUAGES', totalFiles: files.length });
  const plans = planCandidates(candidates, start.limits);

  await send({ t: 'stage', stage: 'PARSING' });
  const toRead = new Map<string, LanguageId>();
  for (const plan of [...skipped, ...plans] satisfies FilePlan[]) {
    if (plan.action === 'READ') toRead.set(plan.path, plan.language);
    else await record(skippedFile(plan, plan.reason));
  }

  const entries = readTar(openArchive(start.archive), {
    select: (header) => {
      const file = discoverEntry(header);
      return Boolean(file?.safe && file.kind === 'file' && toRead.has(file.path));
    },
    maxContentBytes: start.limits.maxFileBytes,
    maxTotalBytes: start.limits.maxExtractedBytes,
    maxEntries: start.limits.maxArchiveEntries,
  });
  let parsedSinceYield = 0;
  for await (const entry of entries) {
    if (!entry.content) continue;
    const file = discoverEntry(entry);
    const language = file ? toRead.get(file.path) : undefined;
    if (!file || !language) continue;
    toRead.delete(file.path);
    // analyzeFile parses text only: the file is never written out, imported or executed.
    await record(analyzeFile({ path: file.path, language, content: entry.content }));
    // Parsing is synchronous: let the channel and timers run every few files.
    if ((parsedSinceYield += 1) % 25 === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  for (const [path, language] of toRead) {
    await record({ ...skippedFile({ path, size: 0, language }, 'EMPTY'), status: 'FAILED', skipReason: null, errorMessage: 'The file could not be read from the repository archive.' });
  }
  await flush();

  await send({ t: 'stage', stage: 'COLLECTING_METRICS' });
  const metrics = collector.summary();

  await send({ t: 'stage', stage: 'DETECTING_DEBT' });
  const report = debt.finish();

  await send({ t: 'done', metrics, report, unrecordedSkips });
}

function main(): void {
  const begin = (message: unknown) => {
    const start = message as SandboxStart | undefined;
    if (!start || start.t !== 'start') {
      process.exitCode = 2;
      return;
    }
    analyze(start)
      .catch(async (error: unknown) => {
        await send(classify(error)).catch(() => undefined);
      })
      .finally(() => process.exit(0));
  };
  if (process.send) {
    process.once('message', begin);
    return;
  }
  // Stdio transport: the first line on stdin is the start message.
  const lines = createInterface({ input: process.stdin });
  lines.once('line', (line) => {
    lines.close();
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      process.exitCode = 2;
      return;
    }
    begin(parsed);
  });
}

main();
