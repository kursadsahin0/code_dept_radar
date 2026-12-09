import { defineConfig, devices } from '@playwright/test';

// Browser smoke tests against a running app (defaults to the local dev server on APP_URL).
// Google sign-in itself needs a human to choose the account, so it is not automated here.
const baseURL = process.env.APP_URL ?? 'http://localhost:3100';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  use: { baseURL, locale: 'tr-TR', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'corepack pnpm exec next dev --port 3100',
    url: baseURL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
