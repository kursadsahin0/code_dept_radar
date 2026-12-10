import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Integration tests run against a real PostgreSQL database (TEST_DATABASE_URL), never the dev database.
try {
  process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)));
} catch {
  // No .env file: variables must come from the environment (CI).
}

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('TEST_DATABASE_URL is required to run tests. See .env.example.');
if (testDatabaseUrl === process.env.DATABASE_URL) throw new Error('TEST_DATABASE_URL must not point at the development database.');

// Throwaway GitHub App credentials for the test run. GitHub itself is never called: tests use a
// mock adapter or a stubbed `fetch`.
// Tests run as the application role (no superuser, no BYPASSRLS, not the table owner), so row-level
// security is enforced exactly as in production. The owner URL is used only for setup and cleanup.
const appDatabaseUrl = testDatabaseUrl.replace(/^(postgres(?:ql)?:\/\/)[^@]*@/, '$1cdr_app:cdr_app_test@');

const testGitHubKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./tests/stubs/server-only.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts'],
    // One shared database: run files and tests sequentially.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: appDatabaseUrl,
      ADMIN_DATABASE_URL: testDatabaseUrl,
      APP_URL: 'http://localhost:3100',
      RESEND_API_KEY: '',
      EMAIL_FROM: '',
      AUTH_REQUIRE_EMAIL_VERIFICATION: 'false',
      GITHUB_APP_ID: '123456',
      GITHUB_APP_SLUG: 'code-debt-radar-test',
      GITHUB_APP_CLIENT_ID: 'Iv1.testclientid',
      GITHUB_APP_CLIENT_SECRET: 'test-client-secret',
      GITHUB_APP_PRIVATE_KEY: testGitHubKey,
      GITHUB_WEBHOOK_SECRET: 'test-webhook-secret',
      ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    },
  },
});
