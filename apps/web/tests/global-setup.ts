import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Applies all migrations to the test database before the suite (this also validates the migrations). */
export default function globalSetup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is required.');
  execFileSync('corepack', ['pnpm', 'exec', 'prisma', 'migrate', 'deploy'], {
    cwd: fileURLToPath(new URL('../../../packages/db', import.meta.url)),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
