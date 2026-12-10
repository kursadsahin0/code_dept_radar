import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The request the route handler is serving: `next/headers` reads from it, as it does in the app. */
let current = new Headers();
vi.mock('next/headers', () => ({ headers: async () => current, cookies: async () => ({ get: () => undefined, getAll: () => [] }) }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

import { GET as compareRoute } from '@/app/api/analyses/[analysisId]/compare/route';
import { GET as distributionsRoute } from '@/app/api/analyses/[analysisId]/distributions/route';
import { GET as hotspotsRoute } from '@/app/api/analyses/[analysisId]/hotspots/route';
import { GET as issuesRoute } from '@/app/api/analyses/[analysisId]/issues/route';
import { GET as overviewRoute } from '@/app/api/analyses/[analysisId]/overview/route';
import { GET as codeRoute } from '@/app/api/issues/[issueId]/code/route';
import { GET as historyRoute } from '@/app/api/issues/[issueId]/history/route';
import { PATCH as statusRoute } from '@/app/api/issues/[issueId]/route';
import { startAnalysis } from '@/modules/analysis/service';
import { createProject } from '@/modules/projects/service';
import { analysisConfig } from '@/server/analysis/config';
import { processNextJob } from '@/server/analysis/worker';
import { admin as db } from './admin-db';
import { setGitHubSourceForTests } from '@/server/github/source';
import { COMMIT_SHA, FakeGitHubSource, repositoryArchive } from './analysis-fixtures';
import { ORIGIN, signUp } from './helpers';

/* The results API through its route handlers, with real sessions: authentication, organization isolation, input. */

type Call = { cookie?: string; method?: 'GET' | 'PATCH'; body?: unknown; origin?: string | null; query?: string };

function request(path: string, call: Call = {}): Request {
  const headers = new Headers();
  if (call.cookie) headers.set('cookie', call.cookie);
  const method = call.method ?? 'GET';
  if (method !== 'GET') {
    if (call.origin !== null) headers.set('origin', call.origin ?? ORIGIN);
    headers.set('content-type', 'application/json');
  }
  current = headers;
  return new Request(`${ORIGIN}${path}${call.query ?? ''}`, { method, headers, body: method === 'GET' ? null : JSON.stringify(call.body ?? {}) });
}

const read = async (response: Response) => ({ status: response.status, body: (await response.json()) as Record<string, unknown>, cache: response.headers.get('cache-control') });

const SOURCE = `// TODO: split\nexport function route(value: number) {\n  let total = value;\n${Array.from({ length: 17 }, () => '  if (total > value) { total += value; }').join('\n')}\n  return total;\n}\n${Array.from({ length: 120 }, (_, i) => `export const value${i} = '${i}';`).join('\n')}\n`;

let source: FakeGitHubSource;

async function setup() {
  const owner = await signUp('Ada', 'ada@example.com');
  const project = await createProject(owner.tenant, { name: 'Alpha', repositoryUrl: 'https://github.com/acme/alpha' });
  source = new FakeGitHubSource();
  source.archive = repositoryArchive([{ path: 'src/app.ts', content: SOURCE }]);
  source.files = { 'src/app.ts': SOURCE };
  setGitHubSourceForTests(source);
  const ids: string[] = [];
  for (let run = 0; run < 2; run += 1) {
    const { id } = await startAnalysis(owner.tenant, project.id);
    await processNextJob('test-worker', { ...analysisConfig(), heartbeatMs: 25 });
    ids.push(id);
  }
  const [baseId, analysisId] = ids as [string, string];
  const issue = await db.analysisIssue.findFirstOrThrow({ where: { analysisId, ruleId: 'complexity/high-cyclomatic' } });
  source.calls = [];
  return { owner, project, baseId, analysisId, issue };
}

/** Every read endpoint of the results page, for one session. */
function reads(analysisId: string, issueId: string, cookie?: string) {
  const call = cookie ? { cookie } : {};
  const analysis = { params: Promise.resolve({ analysisId }) };
  const issue = { params: Promise.resolve({ issueId }) };
  return [
    () => overviewRoute(request(`/api/analyses/${analysisId}/overview`, call), analysis),
    () => distributionsRoute(request(`/api/analyses/${analysisId}/distributions`, call), analysis),
    () => hotspotsRoute(request(`/api/analyses/${analysisId}/hotspots`, call), analysis),
    () => issuesRoute(request(`/api/analyses/${analysisId}/issues`, { ...call, query: '?q=route&sort=line' }), analysis),
    () => compareRoute(request(`/api/analyses/${analysisId}/compare`, call), analysis),
    () => codeRoute(request(`/api/issues/${issueId}/code`, call), issue),
    () => historyRoute(request(`/api/issues/${issueId}/history`, call), issue),
  ];
}

beforeEach(() => {
  current = new Headers();
});

describe('results API', () => {
  it('requires a session on every endpoint and reads no repository content without one', async () => {
    const { analysisId, issue } = await setup();
    for (const call of reads(analysisId, issue.id)) expect(await read(await call())).toMatchObject({ status: 401, body: { error: 'UNAUTHENTICATED' } });
    const patch = await statusRoute(request(`/api/issues/${issue.id}`, { method: 'PATCH', body: { status: 'RESOLVED' } }), { params: Promise.resolve({ issueId: issue.id }) });
    expect(await read(patch)).toMatchObject({ status: 401 });
    expect(source.calls).toEqual([]);
    expect((await db.analysisIssue.findUniqueOrThrow({ where: { id: issue.id } })).status).toBe('OPEN');
  });

  it('serves the overview, distributions, hotspots, comparison, code and history to a member', async () => {
    const { owner, baseId, analysisId, issue } = await setup();
    const [overview, distributions, hotspots, issues, compare, code, history] = await Promise.all(reads(analysisId, issue.id, owner.cookie).map(async (call) => read(await call())));

    for (const response of [overview, distributions, hotspots, issues, compare, code, history]) expect(response).toMatchObject({ status: 200, cache: 'no-store' });
    expect(overview?.body).toMatchObject({ analysisId, evaluated: true, statuses: { detected: 2, unresolved: 2 }, files: { analyzed: 1 }, score: { recorded: { status: 'OK' } } });
    expect(distributions?.body).toMatchObject({ total: 2 });
    expect(hotspots?.body).toMatchObject({ files: [{ filePath: 'src/app.ts', issues: 2 }], functions: [{ name: 'route', complexity: 18 }] });
    expect(issues?.body).toMatchObject({ total: 1, sort: 'line', direction: 'asc', items: [{ id: issue.id, startLine: 2 }] });
    expect(compare?.body).toMatchObject({ ready: true, base: { id: baseId }, comparison: { totals: { new: 0, gone: 0, persistent: 2, increased: 0, decreased: 0 }, bucket: 'new', items: [] } });
    expect(code?.body).toMatchObject({ available: true, filePath: 'src/app.ts', startLine: 2, commitSha: COMMIT_SHA, githubUrl: `https://github.com/acme/alpha/blob/${COMMIT_SHA}/src/app.ts#L2-L22` });
    expect((history?.body.events as { type: string }[]).map((event) => event.type)).toEqual(['DETECTED']);
    // The list carries no description, evidence or code: details are loaded per issue.
    expect(Object.keys((issues?.body.items as Record<string, unknown>[])[0] ?? {})).not.toEqual(expect.arrayContaining(['description', 'evidence', 'suggestion']));
  });

  it('rejects invalid input instead of ignoring it', async () => {
    const { owner, analysisId } = await setup();
    const cookie = owner.cookie;
    const analysis = { params: Promise.resolve({ analysisId }) };
    for (const query of ['?bucket=everything', '?page=0', `?base=${'x'.repeat(80)}`]) {
      expect(await read(await compareRoute(request(`/api/analyses/${analysisId}/compare`, { cookie, query }), analysis))).toMatchObject({ status: 400, body: { error: 'INVALID' } });
    }
    for (const query of ['?sort=title', '?state=closed', '?minConfidence=abc', '?pageSize=100000', '?language=<script>']) {
      expect(await read(await issuesRoute(request(`/api/analyses/${analysisId}/issues`, { cookie, query }), analysis))).toMatchObject({ status: 400, body: { error: 'INVALID' } });
    }
    expect(await read(await compareRoute(request(`/api/analyses/${analysisId}/compare`, { cookie, query: `?base=${analysisId}` }), analysis))).toMatchObject({ status: 409, body: { error: 'CONFLICT' } });
    expect(await read(await compareRoute(request(`/api/analyses/${analysisId}/compare`, { cookie, query: '?base=nope' }), analysis))).toMatchObject({ status: 404 });
  });

  it('answers 404 to another organization, reads no code for it and refuses its status changes', async () => {
    const { analysisId, issue } = await setup();
    const outsider = await signUp('Eve', 'eve@example.com');

    for (const call of reads(analysisId, issue.id, outsider.cookie)) expect(await read(await call())).toMatchObject({ status: 404, body: { error: 'NOT_FOUND' } });
    expect(source.calls).toEqual([]);

    const params = { params: Promise.resolve({ issueId: issue.id }) };
    expect(await read(await statusRoute(request(`/api/issues/${issue.id}`, { method: 'PATCH', cookie: outsider.cookie, body: { status: 'RESOLVED' } }), params))).toMatchObject({ status: 404 });
    expect((await db.analysisIssue.findUniqueOrThrow({ where: { id: issue.id } })).status).toBe('OPEN');
    expect(await db.issueEvent.count({ where: { type: 'STATUS_CHANGED' } })).toBe(0);
  });

  it('changes a status only for a same-origin request of a member, and records it', async () => {
    const { owner, issue } = await setup();
    const params = () => ({ params: Promise.resolve({ issueId: issue.id }) });
    const patch = (call: Call) => statusRoute(request(`/api/issues/${issue.id}`, { method: 'PATCH', cookie: owner.cookie, ...call }), params());

    expect(await read(await patch({ body: { status: 'RESOLVED' }, origin: 'https://evil.example' }))).toMatchObject({ status: 403 });
    expect(await read(await patch({ body: { status: 'RESOLVED' }, origin: null }))).toMatchObject({ status: 403 });
    expect(await read(await patch({ body: { status: 'REOPENED' } }))).toMatchObject({ status: 400 });
    expect(await read(await patch({ body: { status: 'RESOLVED', note: 'x'.repeat(501) } }))).toMatchObject({ status: 400 });
    expect((await db.analysisIssue.findUniqueOrThrow({ where: { id: issue.id } })).status).toBe('OPEN');

    expect(await read(await patch({ body: { status: 'RESOLVED', note: 'Refactored' } }))).toMatchObject({ status: 200, body: { status: 'RESOLVED', changed: true } });
    const history = await read(await historyRoute(request(`/api/issues/${issue.id}/history`, { cookie: owner.cookie }), params()));
    expect((history.body.events as { type: string; toStatus: string | null; note: string | null }[])[0]).toMatchObject({ type: 'STATUS_CHANGED', toStatus: 'RESOLVED', note: 'Refactored' });
    // Resolved is a decision about the issue. The stored finding and its code are unchanged.
    expect(await db.analysisIssue.findUniqueOrThrow({ where: { id: issue.id } })).toMatchObject({ status: 'RESOLVED', startLine: issue.startLine, fingerprint: issue.fingerprint, evidence: issue.evidence });
  });
});
