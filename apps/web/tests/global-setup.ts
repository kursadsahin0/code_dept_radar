import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Before the suite: builds the analysis sandbox, applies all migrations as the table owner, then
 * prepares the application role the tests connect with. The owner (TEST_DATABASE_URL) bypasses row
 * level security, so tests of tenant isolation must run as the application role (see vitest.config.ts).
 */
export default function globalSetup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is required.');
  const root = fileURLToPath(new URL('..', import.meta.url));
  execFileSync(process.execPath, ['scripts/build-sandbox.mjs'], { cwd: root, stdio: 'pipe' });
  execFileSync('corepack', ['pnpm', 'exec', 'prisma', 'migrate', 'deploy'], {
    cwd: fileURLToPath(new URL('../../../packages/db', import.meta.url)),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
  const roleSql = fileURLToPath(new URL('../../../packages/db/sql/app-role.sql', import.meta.url));
  execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', '-f', roleSql], { stdio: 'pipe' });
  // Test-only login for the application role; production sets its own secret (see docs/DEPLOYMENT.md).
  execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', '-c', "ALTER ROLE cdr_app LOGIN PASSWORD 'cdr_app_test'"], { stdio: 'pipe' });
}
