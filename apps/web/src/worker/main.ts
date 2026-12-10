/*
 * Analysis worker entry point: `npm run worker` (see docs/WORKER_SETUP.md).
 * A separate Node.js process from the web app; it shares the database and the server modules.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

const rootEnv = path.resolve(import.meta.dirname, '../../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const { db } = await import('@/server/db');
const { serverEnv } = await import('@/server/env');
const { runWorker } = await import('@/server/analysis/worker');
const { assertSandboxBuilt } = await import('@/server/analysis/sandbox/runner');

// Fail fast on a broken environment, before taking any job.
serverEnv();
assertSandboxBuilt();

// `npm run worker -- --once`: process what is queued, then exit (used by the GitHub Actions workflow).
const drainAndExit = process.argv.includes('--once');

const controller = new AbortController();
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log(`[worker] ${signal} received: finishing running analyses (press again to force quit)`);
    controller.abort();
  });
}

try {
  await runWorker({ signal: controller.signal, drainAndExit, log: (message) => console.log(`[worker] ${new Date().toISOString()} ${message}`) });
} finally {
  await db.$disconnect();
}
