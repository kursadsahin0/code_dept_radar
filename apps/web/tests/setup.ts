import { afterAll, beforeEach, vi } from 'vitest';

import { db } from '@/server/db';
import { admin, disconnectAdmin } from './admin-db';
import { setGitHubApiForTests } from '@/server/github/client';
import { setGitHubSourceForTests } from '@/server/github/source';
import { sentEmails } from './helpers';

// Capture outgoing email instead of calling a provider. `delivered: false` mirrors the unconfigured state.
vi.mock('@/server/email', () => ({
  isEmailDeliveryConfigured: () => false,
  sendEmail: async (message: { to: string; subject: string; text: string; actionUrl?: string }) => {
    sentEmails.push(message);
    return { delivered: false, reason: 'not_configured' };
  },
}));

beforeEach(async () => {
  sentEmails.length = 0;
  setGitHubApiForTests(null);
  setGitHubSourceForTests(null);
  // Cleanup runs as the table owner: the application role cannot truncate, and RLS does not apply here.
  await admin.$executeRawUnsafe(
    'TRUNCATE TABLE users, accounts, sessions, rate_limits, organizations, organization_members, invitations, repositories, projects, analyses, analysis_jobs, analysis_files, analysis_summaries, analysis_issues, issue_events, debt_scores, debt_rule_configurations, analysis_rule_runs, notifications, github_connections, webhook_deliveries, reports RESTART IDENTITY CASCADE',
  );
});

afterAll(async () => {
  await db.$disconnect();
  await disconnectAdmin();
});
