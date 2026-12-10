import 'server-only';

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';

import type { DebtReport, RepositoryMetrics } from '@cdr/analysis-engine';
import type { EngineLimits } from '@cdr/analysis-engine/vocabulary';

import { serverEnv } from '../../env';
import { AnalysisFailure } from '../errors';
import type { SandboxMessage, SandboxStart } from './protocol';

/*
 * Runs the analysis of one repository archive in a separate Node.js process with no authority
 * beyond reading that archive (docs/SECURITY_PLAN.md, "Analysis sandbox").
 *
 *   - Environment: empty as far as the application is concerned. No DATABASE_URL, no GitHub key, no
 *     encryption key, no Firebase account: nothing from the worker's environment reaches the child.
 *   - File system: read access to the child's own bundle and to the one archive path. Writing
 *     anything, reading any other file (including .env) and creating processes are denied by the
 *     permission model of Node.js (`--permission`), which fails the operation with ERR_ACCESS_DENIED.
 *   - Memory: capped by --max-old-space-size. Time: the worker kills the process at the deadline or
 *     on cancellation (SIGKILL), whatever it is doing.
 *   - Channel: a Node IPC channel only. The child sends progress and results; it accepts one start
 *     message.
 *
 * Modes (SANDBOX_MODE):
 *   - ipc (default): the child is forked with an IPC channel. Development and tests.
 *   - stdio: the same child over JSON lines on stdin/stdout, started directly by Node.
 *   - container: the child runs in a container from SANDBOX_IMAGE with no network, a read-only root
 *     file system, no capabilities, a non-root user and only the archive mounted (read-only). This
 *     is the production boundary: the permission model above does not govern sockets, and only the
 *     container denies them. See docker/scanner.Dockerfile and docs/WORKER_SETUP.md.
 */

/** The bundle written by scripts/build-sandbox.mjs, next to apps/web. */
export const SANDBOX_ENTRY = path.resolve(import.meta.dirname ?? process.cwd(), '../../../../dist/sandbox/analysis-child.mjs');

/** The child's environment as the application sets it: empty. The operating system may still add platform variables. */
export const SANDBOX_ENVIRONMENT = Object.freeze({}) as unknown as NodeJS.ProcessEnv;

/** Path of the bundle inside the sandbox image (docker/scanner.Dockerfile). */
export const CONTAINER_ENTRY = '/app/analysis-child.mjs';

/** Node.js arguments that restrict the child to reading its bundle and the granted paths. */
export function sandboxArguments(entry: string, reads: readonly string[], heapMb = 768): string[] {
  return ['--permission', ...[entry, ...reads].map((file) => `--allow-fs-read=${file}`), `--max-old-space-size=${heapMb}`, entry];
}

/** Fails loudly at worker start when the sandbox bundle was never built. Not needed for the container mode. */
export function assertSandboxBuilt(entry = SANDBOX_ENTRY): void {
  if (!existsSync(entry)) throw new Error(`Analysis sandbox is not built (${entry}). Run: npm --workspace @cdr/web run build:sandbox`);
}

export type SandboxMode = 'ipc' | 'stdio' | 'container';

/**
 * Arguments of `docker run` for one analysis: no network, read-only root, no capabilities, non-root,
 * memory and process limits, and the archive's folder mounted read-only at /work. The child still
 * runs under the Node.js permission model inside the container.
 */
export function containerArguments(image: string, archive: string, heapMb = 768): string[] {
  const dir = path.dirname(archive);
  const name = path.basename(archive);
  return [
    'run', '--rm', '-i',
    '--network', 'none',
    '--read-only',
    '--tmpfs', '/tmp:rw,size=64m,mode=1777',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '--user', '10001:10001',
    '--memory', '1g',
    '--pids-limit', '128',
    '-v', `${dir}:/work:ro`,
    image,
    'node',
    ...sandboxArguments(CONTAINER_ENTRY, [`/work/${name}`], heapMb),
  ];
}

function launch(mode: SandboxMode, archive: string, image: string): ChildProcess {
  if (mode === 'ipc') {
    return spawn(process.execPath, sandboxArguments(SANDBOX_ENTRY, [archive]), {
      env: SANDBOX_ENVIRONMENT,
      cwd: path.dirname(SANDBOX_ENTRY),
      // stdout is discarded; stderr shows the child's one-line error logs in the worker's output.
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      windowsHide: true,
    });
  }
  if (mode === 'stdio') {
    return spawn(process.execPath, sandboxArguments(SANDBOX_ENTRY, [archive]), {
      env: SANDBOX_ENVIRONMENT,
      cwd: path.dirname(SANDBOX_ENTRY),
      stdio: ['pipe', 'pipe', 'inherit'],
      windowsHide: true,
    });
  }
  // The container gets its own empty environment; the docker client itself needs none of ours.
  return spawn('docker', containerArguments(image, archive), { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
}

export type SandboxInput = {
  archive: string;
  ignoredPaths: string[];
  limits: EngineLimits;
  batchSize: number;
  ruleSettings: SandboxStart['ruleSettings'];
};

/** What the orchestrator is told while the child works: stages and file batches, in order. */
export type SandboxProgress = Exclude<SandboxMessage, { t: 'done' } | { t: 'failed' }>;

export type SandboxResult = { metrics: RepositoryMetrics; report: DebtReport; unrecordedSkips: number };

function failureOf(message: Extract<SandboxMessage, { t: 'failed' }>): AnalysisFailure {
  switch (message.kind) {
    case 'ARCHIVE_FORMAT':
      return new AnalysisFailure('ARCHIVE_INVALID');
    case 'ARCHIVE_LIMIT':
      return new AnalysisFailure(message.limit === 'TOO_MANY_ENTRIES' ? 'TOO_MANY_FILES' : 'ARCHIVE_TOO_LARGE');
    default:
      return new AnalysisFailure('INTERNAL');
  }
}

/**
 * Analyzes one archive in the sandbox. Progress is handed to `onProgress` one message at a time, in
 * order, and the promise resolves with the final metrics and debt report. Rejects with an
 * AnalysisFailure when the archive is refused or the child fails, and with the abort reason when
 * `signal` aborts (the child is killed first). Nothing here reads the database.
 */
export function analyzeInSandbox(
  input: SandboxInput,
  options: { signal: AbortSignal; onProgress: (message: SandboxProgress) => Promise<void>; mode?: SandboxMode },
): Promise<SandboxResult> {
  const mode = options.mode ?? serverEnv().SANDBOX_MODE;
  if (mode !== 'container') assertSandboxBuilt();
  return new Promise<SandboxResult>((resolve, reject) => {
    const child: ChildProcess = launch(mode, input.archive, serverEnv().SANDBOX_IMAGE);

    let settled = false;
    // Messages are handled one after another, so a stage is never reported after the next one.
    let queue: Promise<void> = Promise.resolve();

    const kill = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    };
    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      options.signal.removeEventListener('abort', onAbort);
      action();
    };
    const onAbort = () => {
      kill();
      settle(() => reject(options.signal.reason ?? new Error('Analysis aborted.')));
    };
    if (options.signal.aborted) onAbort();
    options.signal.addEventListener('abort', onAbort, { once: true });

    const start: SandboxStart = { t: 'start', archive: input.archive, ignoredPaths: input.ignoredPaths, limits: input.limits, batchSize: input.batchSize, ruleSettings: input.ruleSettings };
    const failStart = () => {
      kill();
      settle(() => reject(new AnalysisFailure('INTERNAL')));
    };
    const handle = (raw: unknown) => {
      queue = queue
        .then(async () => {
          if (settled) return;
          const message = raw as SandboxMessage;
          if (message.t === 'done') {
            settle(() => resolve({ metrics: message.metrics, report: message.report, unrecordedSkips: message.unrecordedSkips }));
          } else if (message.t === 'failed') {
            settle(() => reject(failureOf(message)));
          } else {
            await options.onProgress(message);
          }
        })
        .catch((error: unknown) => {
          // The orchestrator stops the analysis (cancel, timeout, lost lock) by throwing here.
          kill();
          settle(() => reject(error));
        });
    };

    if (mode === 'ipc') {
      child.send(start, (error) => {
        if (error) failStart();
      });
      child.on('message', handle);
    } else {
      child.stdin?.on('error', failStart);
      child.stdin?.write(`${JSON.stringify(start)}\n`, (error) => {
        if (error) failStart();
      });
      const lines = createInterface({ input: child.stdout! });
      lines.on('line', (line) => {
        let message: unknown;
        try {
          message = JSON.parse(line);
        } catch {
          // Anything but protocol messages on stdout is a broken child.
          failStart();
          return;
        }
        handle(message);
      });
    }

    child.on('error', failStart);

    // Exit without a result (crash, kill by the operating system): handled after the queued messages.
    child.on('exit', () => {
      queue = queue.then(() => settle(() => reject(new AnalysisFailure('INTERNAL'))));
    });
  });
}
