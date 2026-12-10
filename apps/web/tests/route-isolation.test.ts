import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Cross-organization isolation for EVERY API route, through the route handlers themselves.
 *
 * For each route: a member of organization B calls it with the identifiers of organization A's
 * project, analysis, issue and report. The answer must be 404 (the same answer as for a missing
 * resource), it must not reveal A's data, and A's data must be unchanged afterwards. The owner of
 * A calls the same GET routes and gets a real answer, so the fixtures are proven to be reachable.
 *
 * The coverage test at the end fails when a route file exists that is neither in CASES nor in
 * EXCLUDED, so a new route cannot ship without an isolation case.
 */

let current = new Headers();
vi.mock('next/headers', () => ({
  headers: async () => current,
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => undefined, delete: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  redirect: (target: string) => {
    throw new Error(`redirect:${target}`);
  },
}));
// `after()` schedules report generation after a response; outside a request it is not available in tests.
vi.mock('next/server', async (importOriginal) => ({ ...(await importOriginal<typeof import('next/server')>()), after: () => undefined }));

import * as analysisCompare from '@/app/api/analyses/[analysisId]/compare/route';
import * as analysisDebtScore from '@/app/api/analyses/[analysisId]/debt-score/route';
import * as analysisDistributions from '@/app/api/analyses/[analysisId]/distributions/route';
import * as analysisHotspots from '@/app/api/analyses/[analysisId]/hotspots/route';
import * as analysisIssues from '@/app/api/analyses/[analysisId]/issues/route';
import * as analysisOverview from '@/app/api/analyses/[analysisId]/overview/route';
import * as analysisProgress from '@/app/api/analyses/[analysisId]/route';
import * as issueAcknowledge from '@/app/api/issues/[issueId]/acknowledge/route';
import * as issueCode from '@/app/api/issues/[issueId]/code/route';
import * as issueHistory from '@/app/api/issues/[issueId]/history/route';
import * as issueIgnore from '@/app/api/issues/[issueId]/ignore/route';
import * as issueDetail from '@/app/api/issues/[issueId]/route';
import * as analyticsComplexity from '@/app/api/projects/[projectId]/analytics/complexity/route';
import * as analyticsFile from '@/app/api/projects/[projectId]/analytics/file/route';
import * as analyticsHealth from '@/app/api/projects/[projectId]/analytics/health/route';
import * as analyticsHotspots from '@/app/api/projects/[projectId]/analytics/hotspots/route';
import * as analyticsInsights from '@/app/api/projects/[projectId]/analytics/insights/route';
import * as analyticsIssues from '@/app/api/projects/[projectId]/analytics/issues/route';
import * as analyticsLanguages from '@/app/api/projects/[projectId]/analytics/languages/route';
import * as analyticsLifecycle from '@/app/api/projects/[projectId]/analytics/lifecycle/route';
import * as analyticsOverview from '@/app/api/projects/[projectId]/analytics/overview/route';
import * as analyticsRemediation from '@/app/api/projects/[projectId]/analytics/remediation/route';
import * as debtRules from '@/app/api/projects/[projectId]/debt-rules/route';
import * as projectReports from '@/app/api/projects/[projectId]/reports/route';
import * as projectReportPreview from '@/app/api/projects/[projectId]/reports/preview/route';
import * as reportDetail from '@/app/api/reports/[reportId]/route';
import * as reportDownload from '@/app/api/reports/[reportId]/download/route';
import * as reportRetry from '@/app/api/reports/[reportId]/retry/route';
import { createProject } from '@/modules/projects/service';
import { admin as db } from './admin-db';
import { ORIGIN, signUp } from './helpers';

type Ids = { project: string; analysis: string; issue: string; report: string };
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Case = {
  /** Route file, relative to src/app/api. */
  file: string;
  method: Method;
  /** Path (with query) for the identifiers of the victim organization. */
  path: (ids: Ids) => string;
  body?: unknown;
  /** The owner's answer when the fixture is reachable but the route has its own precondition (default 200). */
  ownStatus?: number;
  /** Which route parameter holds which identifier. */
  params: (ids: Ids) => Record<string, string>;
  handler: Handler;
};

const JSON_BODY = { 'content-type': 'application/json' };
const mutation = (body?: unknown) => (body === undefined ? {} : { body });

/** Route modules export their verbs; the test calls them the way Next.js does. */
const verb = (module: Record<string, unknown>, method: Method): Handler => module[method] as Handler;

const CASES: Case[] = [
  // ── analyses ──
  { file: 'analyses/[analysisId]/compare/route.ts', method: 'GET', path: (i) => `/api/analyses/${i.analysis}/compare?baseAnalysisId=${i.analysis}`, params: (i) => ({ analysisId: i.analysis }), handler: verb(analysisCompare, 'GET') },
  { file: 'analyses/[analysisId]/debt-score/route.ts', method: 'GET', path: (i) => `/api/analyses/${i.analysis}/debt-score`, params: (i) => ({ analysisId: i.analysis }), handler: verb(analysisDebtScore, 'GET') },
  { file: 'analyses/[analysisId]/distributions/route.ts', method: 'GET', path: (i) => `/api/analyses/${i.analysis}/distributions`, params: (i) => ({ analysisId: i.analysis }), handler: verb(analysisDistributions, 'GET') },
  { file: 'analyses/[analysisId]/hotspots/route.ts', method: 'GET', path: (i) => `/api/analyses/${i.analysis}/hotspots`, params: (i) => ({ analysisId: i.analysis }), handler: verb(analysisHotspots, 'GET') },
  { file: 'analyses/[analysisId]/issues/route.ts', method: 'GET', path: (i) => `/api/analyses/${i.analysis}/issues`, params: (i) => ({ analysisId: i.analysis }), handler: verb(analysisIssues, 'GET') },
  { file: 'analyses/[analysisId]/overview/route.ts', method: 'GET', path: (i) => `/api/analyses/${i.analysis}/overview`, params: (i) => ({ analysisId: i.analysis }), handler: verb(analysisOverview, 'GET') },
  { file: 'analyses/[analysisId]/route.ts', method: 'GET', path: (i) => `/api/analyses/${i.analysis}`, params: (i) => ({ analysisId: i.analysis }), handler: verb(analysisProgress, 'GET') },
  // ── issues ──
  { file: 'issues/[issueId]/route.ts', method: 'GET', path: (i) => `/api/issues/${i.issue}`, params: (i) => ({ issueId: i.issue }), handler: verb(issueDetail, 'GET') },
  { file: 'issues/[issueId]/route.ts', method: 'PATCH', path: (i) => `/api/issues/${i.issue}`, ...mutation({ status: 'ACKNOWLEDGED' }), params: (i) => ({ issueId: i.issue }), handler: verb(issueDetail, 'PATCH') },
  { file: 'issues/[issueId]/code/route.ts', method: 'GET', path: (i) => `/api/issues/${i.issue}/code`, params: (i) => ({ issueId: i.issue }), handler: verb(issueCode, 'GET') },
  { file: 'issues/[issueId]/history/route.ts', method: 'GET', path: (i) => `/api/issues/${i.issue}/history`, params: (i) => ({ issueId: i.issue }), handler: verb(issueHistory, 'GET') },
  { file: 'issues/[issueId]/acknowledge/route.ts', method: 'POST', path: (i) => `/api/issues/${i.issue}/acknowledge`, ...mutation({}), params: (i) => ({ issueId: i.issue }), handler: verb(issueAcknowledge, 'POST') },
  { file: 'issues/[issueId]/ignore/route.ts', method: 'POST', path: (i) => `/api/issues/${i.issue}/ignore`, ...mutation({ reason: 'WONT_FIX' }), params: (i) => ({ issueId: i.issue }), handler: verb(issueIgnore, 'POST') },
  // ── project analytics ──
  { file: 'projects/[projectId]/analytics/complexity/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/complexity`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsComplexity, 'GET') },
  { file: 'projects/[projectId]/analytics/file/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/file?path=src/app.ts`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsFile, 'GET') },
  { file: 'projects/[projectId]/analytics/health/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/health`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsHealth, 'GET') },
  { file: 'projects/[projectId]/analytics/hotspots/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/hotspots`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsHotspots, 'GET') },
  { file: 'projects/[projectId]/analytics/insights/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/insights`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsInsights, 'GET') },
  { file: 'projects/[projectId]/analytics/issues/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/issues`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsIssues, 'GET') },
  { file: 'projects/[projectId]/analytics/languages/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/languages`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsLanguages, 'GET') },
  { file: 'projects/[projectId]/analytics/lifecycle/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/lifecycle`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsLifecycle, 'GET') },
  { file: 'projects/[projectId]/analytics/overview/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/overview`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsOverview, 'GET') },
  { file: 'projects/[projectId]/analytics/remediation/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/analytics/remediation`, params: (i) => ({ projectId: i.project }), handler: verb(analyticsRemediation, 'GET') },
  // ── project rules and reports ──
  { file: 'projects/[projectId]/debt-rules/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/debt-rules`, params: (i) => ({ projectId: i.project }), handler: verb(debtRules, 'GET') },
  { file: 'projects/[projectId]/debt-rules/route.ts', method: 'PATCH', path: (i) => `/api/projects/${i.project}/debt-rules`, ...mutation({ ruleId: 'complexity/high', enabled: false }), params: (i) => ({ projectId: i.project }), handler: verb(debtRules, 'PATCH') },
  { file: 'projects/[projectId]/reports/route.ts', method: 'GET', path: (i) => `/api/projects/${i.project}/reports`, params: (i) => ({ projectId: i.project }), handler: verb(projectReports, 'GET') },
  { file: 'projects/[projectId]/reports/route.ts', method: 'POST', path: (i) => `/api/projects/${i.project}/reports`, ...mutation({ type: 'EXECUTIVE_SUMMARY', format: 'JSON', title: 'Attacker report' }), params: (i) => ({ projectId: i.project }), handler: verb(projectReports, 'POST') },
  { file: 'projects/[projectId]/reports/preview/route.ts', method: 'POST', path: (i) => `/api/projects/${i.project}/reports/preview`, ...mutation({ type: 'EXECUTIVE_SUMMARY', format: 'JSON', title: 'Attacker report' }), params: (i) => ({ projectId: i.project }), handler: verb(projectReportPreview, 'POST') },
  // ── reports ──
  { file: 'reports/[reportId]/route.ts', method: 'GET', path: (i) => `/api/reports/${i.report}`, params: (i) => ({ reportId: i.report }), handler: verb(reportDetail, 'GET') },
  { file: 'reports/[reportId]/route.ts', method: 'DELETE', path: (i) => `/api/reports/${i.report}`, params: (i) => ({ reportId: i.report }), handler: verb(reportDetail, 'DELETE') },
  { file: 'reports/[reportId]/download/route.ts', method: 'GET', path: (i) => `/api/reports/${i.report}/download`, params: (i) => ({ reportId: i.report }), ownStatus: 409, handler: verb(reportDownload, 'GET') },
  { file: 'reports/[reportId]/retry/route.ts', method: 'POST', path: (i) => `/api/reports/${i.report}/retry`, ...mutation({}), params: (i) => ({ reportId: i.report }), handler: verb(reportRetry, 'POST') },
];

/**
 * Route files that are not scoped to an organization by their URL. Each is covered by its own test
 * suite, named here so the exclusion is visible and reviewed.
 */
const EXCLUDED: Record<string, string> = {
  'auth/firebase/session/route.ts': 'Signs a user in with a verified Google ID token; no organization yet. firebase-session-route.test.ts',
  'integrations/github/callback/route.ts': 'GitHub redirect; trusted only through the signed state cookie of this user. github-routes.test.ts',
  'webhooks/github/route.ts': 'GitHub webhook; trusted only with a valid HMAC signature. github-routes.test.ts',
};

const API_DIRECTORY = fileURLToPath(new URL('../src/app/api/', import.meta.url));

/** Every route.ts under src/app/api, relative to it. */
function listRouteFiles(directory = API_DIRECTORY, prefix = ''): string[] {
  return readdirSync(directory)
    .flatMap((name) => {
      const full = path.join(directory, name);
      const relative = `${prefix}${name}`;
      if (statSync(full).isDirectory()) return listRouteFiles(`${full}/`, `${relative}/`);
      return name === 'route.ts' ? [relative] : [];
    })
    .sort();
}

/** Builds the fixtures of the victim (organization A) and returns the attacker (organization B). */
async function scenario() {
  const owner = await signUp('Ada', 'ada@example.com');
  const attacker = await signUp('Bob', 'bob@example.com');
  const project = await createProject(owner.tenant, { name: 'Alpha API', repositoryUrl: 'https://github.com/acme/alpha' });
  const analysis = await db.analysis.create({
    data: { organizationId: owner.organization.id, projectId: project.id, number: 1, status: 'COMPLETED', trigger: 'MANUAL', healthScore: 71, finishedAt: new Date(), debtEvaluatedAt: new Date() },
  });
  const issue = await db.analysisIssue.create({
    data: {
      organizationId: owner.organization.id,
      projectId: project.id,
      analysisId: analysis.id,
      fingerprint: 'fp-victim',
      ruleId: 'complexity/high',
      title: 'Victim issue',
      description: 'Cyclomatic complexity is above the threshold.',
      effortMinutes: 45,
      category: 'COMPLEXITY',
      severity: 'HIGH',
      confidence: 'HIGH',
      filePath: 'src/index.ts',
      startLine: 12,
    },
  });
  const report = await db.report.create({
    data: { organizationId: owner.organization.id, projectId: project.id, title: 'Victim report', type: 'EXECUTIVE_SUMMARY', format: 'JSON', status: 'COMPLETED', parameters: {}, sourceAnalysisIds: [analysis.id] },
  });
  const ids: Ids = { project: project.id, analysis: analysis.id, issue: issue.id, report: report.id };
  return { owner, attacker, ids };
}

/** The state an attacker must not change: the victim's rows, read straight from the database. */
async function victimState(ids: Ids) {
  const [project, analysis, issue, report, rules] = await Promise.all([
    db.project.findUnique({ where: { id: ids.project } }),
    db.analysis.findUnique({ where: { id: ids.analysis } }),
    db.analysisIssue.findUnique({ where: { id: ids.issue } }),
    db.report.findUnique({ where: { id: ids.report } }),
    db.debtRuleConfiguration.findMany({ where: { projectId: ids.project } }),
  ]);
  return JSON.stringify({ project, analysis, issue, report, rules });
}

function requestFor(c: Case, ids: Ids, cookie: string | undefined): Request {
  const headers = new Headers(c.body === undefined ? {} : JSON_BODY);
  if (cookie) headers.set('cookie', cookie);
  // Every mutation carries the application's own origin, so it reaches the handler's checks.
  if (c.method !== 'GET') headers.set('origin', ORIGIN);
  current = headers;
  return new Request(`${ORIGIN}${c.path(ids)}`, {
    method: c.method,
    headers,
    ...(c.body === undefined ? {} : { body: JSON.stringify(c.body) }),
  });
}

const context = (c: Case, ids: Ids) => ({ params: Promise.resolve(c.params(ids)) });

beforeEach(() => {
  current = new Headers();
});

describe('every API route refuses resources of another organization', () => {
  it('has an isolation case or an explicit exclusion for every route file', () => {
    const covered = [...new Set(CASES.map((c) => c.file))];
    const excluded = Object.keys(EXCLUDED);
    expect(covered.filter((file) => excluded.includes(file))).toEqual([]);
    expect(listRouteFiles()).toEqual([...covered, ...excluded].sort());
  });

  it.each(CASES.map((c) => [`${c.method} /api/${c.file}`, c] as const))('%s', async (_name, c) => {
    const { owner, attacker, ids } = await scenario();
    const before = await victimState(ids);

    const refused = await c.handler(requestFor(c, ids, attacker.cookie), context(c, ids));
    const refusedBody = await refused.text();
    expect(refused.status, `attacker answer: ${refusedBody.slice(0, 200)}`).toBe(404);
    expect(refusedBody).not.toContain('Alpha API');
    expect(refusedBody).not.toContain('Victim');
    expect(await victimState(ids)).toBe(before);

    // The same request from the owner gets a real answer, so the 404 above is about the organization, not a bad fixture.
    if (c.method === 'GET') {
      const own = await c.handler(requestFor(c, ids, owner.cookie), context(c, ids));
      expect(own.status, `owner answer: ${(await own.text()).slice(0, 200)}`).toBe(c.ownStatus ?? 200);
    }
  });

  it('keeps the victim data unchanged after the attacker has called every route', async () => {
    const { attacker, ids } = await scenario();
    const before = await victimState(ids);
    for (const c of CASES) {
      await c.handler(requestFor(c, ids, attacker.cookie), context(c, ids));
    }
    expect(await victimState(ids)).toBe(before);
  });
});
