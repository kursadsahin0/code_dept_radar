import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The request the route handler is serving: `next/headers` reads from it, as it does in the app. */
let current = new Headers();
vi.mock('next/headers', () => ({ headers: async () => current, cookies: async () => ({ get: () => undefined, getAll: () => [] }) }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

import { GET as getDebtScoreRoute } from '@/app/api/analyses/[analysisId]/debt-score/route';
import { GET as listIssuesRoute } from '@/app/api/analyses/[analysisId]/issues/route';
import { POST as acknowledgeRoute } from '@/app/api/issues/[issueId]/acknowledge/route';
import { POST as ignoreRoute } from '@/app/api/issues/[issueId]/ignore/route';
import { GET as getIssueRoute, PATCH as patchIssueRoute } from '@/app/api/issues/[issueId]/route';
import { GET as listRulesRoute, PATCH as patchRulesRoute } from '@/app/api/projects/[projectId]/debt-rules/route';
import { startAnalysis } from '@/modules/analysis/service';
import { createProject } from '@/modules/projects/service';
import { analysisConfig } from '@/server/analysis/config';
import { processNextJob } from '@/server/analysis/worker';
import { admin as db } from './admin-db';
import { setGitHubSourceForTests } from '@/server/github/source';
import { FakeGitHubSource, repositoryArchive } from './analysis-fixtures';
import { ORIGIN, signUp } from './helpers';

/* The debt API through its route handlers, with real sessions: authentication, origin, input, isolation. */

type Call = { cookie?: string; method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; origin?: string | null; contentType?: string | null; query?: string };

function request(path: string, call: Call = {}): Request {
  const headers = new Headers();
  if (call.cookie) headers.set('cookie', call.cookie);
  const method = call.method ?? 'GET';
  if (method !== 'GET') {
    if (call.origin !== null) headers.set('origin', call.origin ?? ORIGIN);
    if (call.contentType !== null) headers.set('content-type', call.contentType ?? 'application/json');
  }
  current = headers;
  return new Request(`${ORIGIN}${path}${call.query ?? ''}`, { method, headers, body: method === 'GET' ? null : typeof call.body === 'string' ? call.body : JSON.stringify(call.body ?? {}) });
}

const read = async (response: Response) => ({ status: response.status, body: (await response.json()) as Record<string, unknown>, cache: response.headers.get('cache-control') });

const SOURCE = `// TODO: split\nexport function route(value: number) {\n  let total = value;\n${Array.from({ length: 17 }, () => '  if (total > value) { total += value; }').join('\n')}\n  return total;\n}\n${Array.from({ length: 120 }, (_, i) => `export const value${i} = '${i}';`).join('\n')}\n`;

async function setup() {
  const owner = await signUp('Ada', 'ada@example.com');
  const project = await createProject(owner.tenant, { name: 'Alpha', repositoryUrl: 'https://github.com/acme/alpha' });
  const source = new FakeGitHubSource();
  source.archive = repositoryArchive([{ path: 'src/app.ts', content: SOURCE }]);
  setGitHubSourceForTests(source);
  const { id: analysisId } = await startAnalysis(owner.tenant, project.id);
  await processNextJob('test-worker', { ...analysisConfig(), heartbeatMs: 25 });
  const issue = await db.analysisIssue.findFirstOrThrow({ where: { analysisId, ruleId: 'complexity/high-cyclomatic' } });
  return { owner, project, analysisId, issue };
}

beforeEach(() => {
  current = new Headers();
});

describe('debt API', () => {
  it('requires a session on every endpoint', async () => {
    const { project, analysisId, issue } = await setup();
    const responses = [
      await listIssuesRoute(request(`/api/analyses/${analysisId}/issues`), { params: Promise.resolve({ analysisId }) }),
      await getDebtScoreRoute(request(`/api/analyses/${analysisId}/debt-score`), { params: Promise.resolve({ analysisId }) }),
      await getIssueRoute(request(`/api/issues/${issue.id}`), { params: Promise.resolve({ issueId: issue.id }) }),
      await patchIssueRoute(request(`/api/issues/${issue.id}`, { method: 'PATCH', body: { status: 'RESOLVED' } }), { params: Promise.resolve({ issueId: issue.id }) }),
      await ignoreRoute(request(`/api/issues/${issue.id}/ignore`, { method: 'POST' }), { params: Promise.resolve({ issueId: issue.id }) }),
      await acknowledgeRoute(request(`/api/issues/${issue.id}/acknowledge`, { method: 'POST' }), { params: Promise.resolve({ issueId: issue.id }) }),
      await listRulesRoute(request(`/api/projects/${project.id}/debt-rules`), { params: Promise.resolve({ projectId: project.id }) }),
      await patchRulesRoute(request(`/api/projects/${project.id}/debt-rules`, { method: 'PATCH', body: { ruleId: 'maintainability/todo-marker', enabled: false } }), { params: Promise.resolve({ projectId: project.id }) }),
    ];
    for (const response of responses) expect(await read(response)).toMatchObject({ status: 401, body: { error: 'UNAUTHENTICATED' } });
    expect(await db.analysisIssue.count({ where: { status: { not: 'OPEN' } } })).toBe(0);
    expect(await db.debtRuleConfiguration.count()).toBe(0);
  });

  it('serves issues, an issue, the score and the rules to a signed-in member of the organization', async () => {
    const { owner, project, analysisId, issue } = await setup();
    const cookie = owner.cookie;

    const list = await read(await listIssuesRoute(request(`/api/analyses/${analysisId}/issues`, { cookie, query: '?severity=HIGH&severity=INFO&pageSize=10' }), { params: Promise.resolve({ analysisId }) }));
    expect(list).toMatchObject({ status: 200, cache: 'no-store', body: { total: 2, page: 1 } });
    expect((list.body.items as { ruleId: string }[]).map((item) => item.ruleId)).toEqual(['complexity/high-cyclomatic', 'maintainability/todo-marker']);
    expect(await read(await listIssuesRoute(request(`/api/analyses/${analysisId}/issues`, { cookie, query: '?severity=URGENT' }), { params: Promise.resolve({ analysisId }) }))).toMatchObject({ status: 400, body: { error: 'INVALID' } });

    const detail = await read(await getIssueRoute(request(`/api/issues/${issue.id}`, { cookie }), { params: Promise.resolve({ issueId: issue.id }) }));
    expect(detail).toMatchObject({ status: 200, body: { id: issue.id, symbolName: 'route', severity: 'HIGH', current: true, rule: { id: 'complexity/high-cyclomatic' }, evidence: { value: 18, threshold: 15 } } });

    const score = await read(await getDebtScoreRoute(request(`/api/analyses/${analysisId}/debt-score`, { cookie }), { params: Promise.resolve({ analysisId }) }));
    expect(score).toMatchObject({ status: 200, body: { evaluated: true, recorded: { status: 'OK', methodologyVersion: 2, totalIssues: 2 } } });
    expect((score.body.rules as unknown[]).length).toBe(24);

    const rules = await read(await listRulesRoute(request(`/api/projects/${project.id}/debt-rules`, { cookie }), { params: Promise.resolve({ projectId: project.id }) }));
    expect(rules.status).toBe(200);
    expect(Object.keys(rules.body).length).toBe(24);
  });

  it('changes an issue through PATCH, ignore and acknowledge, and validates the input', async () => {
    const { owner, analysisId, issue } = await setup();
    const cookie = owner.cookie;
    const params = { params: Promise.resolve({ issueId: issue.id }) };

    expect(await read(await acknowledgeRoute(request(`/api/issues/${issue.id}/acknowledge`, { cookie, method: 'POST', body: { note: 'Seen' } }), params))).toMatchObject({ status: 200, body: { status: 'ACKNOWLEDGED', changed: true } });
    expect(await read(await ignoreRoute(request(`/api/issues/${issue.id}/ignore`, { cookie, method: 'POST', body: { reason: 'FALSE_POSITIVE' } }), params))).toMatchObject({ status: 200, body: { status: 'FALSE_POSITIVE' } });
    // An ignored issue can only be reopened.
    expect(await read(await patchIssueRoute(request(`/api/issues/${issue.id}`, { cookie, method: 'PATCH', body: { status: 'RESOLVED' } }), params))).toMatchObject({ status: 409, body: { error: 'CONFLICT' } });
    expect(await read(await patchIssueRoute(request(`/api/issues/${issue.id}`, { cookie, method: 'PATCH', body: { status: 'OPEN' } }), params))).toMatchObject({ status: 200, body: { status: 'OPEN' } });

    for (const body of [{ status: 'REOPENED' }, { status: 'DELETED' }, {}, { status: 'RESOLVED', note: 'x'.repeat(600) }, 'not json', [1, 2]]) {
      expect((await read(await patchIssueRoute(request(`/api/issues/${issue.id}`, { cookie, method: 'PATCH', body }), params))).status).toBe(400);
    }
    expect(await read(await ignoreRoute(request(`/api/issues/${issue.id}/ignore`, { cookie, method: 'POST', body: { reason: 'RESOLVED' } }), params))).toMatchObject({ status: 400 });
    expect(await read(await getIssueRoute(request('/api/issues/missing', { cookie }), { params: Promise.resolve({ issueId: 'missing' }) }))).toMatchObject({ status: 404, body: { error: 'NOT_FOUND' } });
    expect(await db.analysisIssue.findUniqueOrThrow({ where: { id: issue.id } })).toMatchObject({ status: 'OPEN', analysisId });
  });

  it('refuses state-changing requests that do not come from the application itself', async () => {
    const { owner, project, issue } = await setup();
    const cookie = owner.cookie;
    const params = { params: Promise.resolve({ issueId: issue.id }) };
    const body = { status: 'RESOLVED' };

    for (const call of [{ origin: 'https://evil.example.com' }, { origin: null }, { origin: 'null' }] satisfies Call[]) {
      expect(await read(await patchIssueRoute(request(`/api/issues/${issue.id}`, { cookie, method: 'PATCH', body, ...call }), params))).toMatchObject({ status: 403, body: { error: 'FORBIDDEN' } });
      expect(await read(await ignoreRoute(request(`/api/issues/${issue.id}/ignore`, { cookie, method: 'POST', ...call }), params))).toMatchObject({ status: 403 });
      expect(await read(await patchRulesRoute(request(`/api/projects/${project.id}/debt-rules`, { cookie, method: 'PATCH', body: { ruleId: 'maintainability/todo-marker', enabled: false }, ...call }), { params: Promise.resolve({ projectId: project.id }) }))).toMatchObject({ status: 403 });
    }
    // A form post from another page cannot carry JSON.
    for (const contentType of ['text/plain', 'application/x-www-form-urlencoded', null]) {
      expect((await read(await patchIssueRoute(request(`/api/issues/${issue.id}`, { cookie, method: 'PATCH', body, contentType }), params))).status).toBe(400);
    }
    expect(await db.analysisIssue.findUniqueOrThrow({ where: { id: issue.id } })).toMatchObject({ status: 'OPEN' });
    expect(await db.debtRuleConfiguration.count()).toBe(0);
  });

  it('hides everything from another organization and keeps rule changes to owners and admins', async () => {
    const { owner, project, analysisId, issue } = await setup();
    const stranger = await signUp('Bob', 'bob@example.com');
    const issueParams = { params: Promise.resolve({ issueId: issue.id }) };
    const projectParams = { params: Promise.resolve({ projectId: project.id }) };
    const change = { ruleId: 'maintainability/todo-marker', enabled: false };

    const cookie = stranger.cookie;
    expect((await read(await listIssuesRoute(request(`/api/analyses/${analysisId}/issues`, { cookie }), { params: Promise.resolve({ analysisId }) }))).status).toBe(404);
    expect((await read(await getDebtScoreRoute(request(`/api/analyses/${analysisId}/debt-score`, { cookie }), { params: Promise.resolve({ analysisId }) }))).status).toBe(404);
    expect((await read(await getIssueRoute(request(`/api/issues/${issue.id}`, { cookie }), issueParams))).status).toBe(404);
    expect((await read(await patchIssueRoute(request(`/api/issues/${issue.id}`, { cookie, method: 'PATCH', body: { status: 'RESOLVED' } }), issueParams))).status).toBe(404);
    expect((await read(await ignoreRoute(request(`/api/issues/${issue.id}/ignore`, { cookie, method: 'POST' }), issueParams))).status).toBe(404);
    expect((await read(await acknowledgeRoute(request(`/api/issues/${issue.id}/acknowledge`, { cookie, method: 'POST' }), issueParams))).status).toBe(404);
    expect((await read(await listRulesRoute(request(`/api/projects/${project.id}/debt-rules`, { cookie }), projectParams))).status).toBe(404);
    expect((await read(await patchRulesRoute(request(`/api/projects/${project.id}/debt-rules`, { cookie, method: 'PATCH', body: change }), projectParams))).status).toBe(404);
    expect(await db.analysisIssue.findUniqueOrThrow({ where: { id: issue.id } })).toMatchObject({ status: 'OPEN' });

    // The owner may change rules; input is validated against the rule's own thresholds.
    expect(await read(await patchRulesRoute(request(`/api/projects/${project.id}/debt-rules`, { cookie: owner.cookie, method: 'PATCH', body: { ruleId: 'complexity/high-cyclomatic', thresholds: { threshold: 0 } } }), projectParams))).toMatchObject({ status: 400, body: { error: 'INVALID', field: 'thresholds' } });
    expect(await read(await patchRulesRoute(request(`/api/projects/${project.id}/debt-rules`, { cookie: owner.cookie, method: 'PATCH', body: { ruleId: 'nope/nope', enabled: false } }), projectParams))).toMatchObject({ status: 404 });
    expect(await read(await patchRulesRoute(request(`/api/projects/${project.id}/debt-rules`, { cookie: owner.cookie, method: 'PATCH', body: change }), projectParams))).toMatchObject({ status: 200, body: { id: 'maintainability/todo-marker', enabled: false } });

    // A member of the organization reads and triages, but cannot change rules.
    await db.organizationMember.update({ where: { organizationId_userId: { organizationId: owner.organization.id, userId: owner.user.id } }, data: { role: 'MEMBER' } });
    expect(await read(await patchRulesRoute(request(`/api/projects/${project.id}/debt-rules`, { cookie: owner.cookie, method: 'PATCH', body: { ...change, enabled: true } }), projectParams))).toMatchObject({ status: 403, body: { error: 'FORBIDDEN' } });
    expect(await read(await acknowledgeRoute(request(`/api/issues/${issue.id}/acknowledge`, { cookie: owner.cookie, method: 'POST' }), issueParams))).toMatchObject({ status: 200, body: { status: 'ACKNOWLEDGED' } });
    expect(await db.debtRuleConfiguration.findMany()).toMatchObject([{ ruleId: 'maintainability/todo-marker', enabled: false }]);
  });
});
