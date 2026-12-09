import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The request the route handler is serving: `next/headers` reads from it, as it does in the app. */
let current = new Headers();
vi.mock('next/headers', () => ({ headers: async () => current, cookies: async () => ({ get: () => undefined, getAll: () => [] }) }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

import { GET as complexityRoute } from '@/app/api/projects/[projectId]/analytics/complexity/route';
import { GET as fileRoute } from '@/app/api/projects/[projectId]/analytics/file/route';
import { GET as healthRoute } from '@/app/api/projects/[projectId]/analytics/health/route';
import { GET as hotspotsRoute } from '@/app/api/projects/[projectId]/analytics/hotspots/route';
import { GET as insightsRoute } from '@/app/api/projects/[projectId]/analytics/insights/route';
import { GET as issuesRoute } from '@/app/api/projects/[projectId]/analytics/issues/route';
import { GET as languagesRoute } from '@/app/api/projects/[projectId]/analytics/languages/route';
import { GET as lifecycleRoute } from '@/app/api/projects/[projectId]/analytics/lifecycle/route';
import { GET as overviewRoute } from '@/app/api/projects/[projectId]/analytics/overview/route';
import { GET as remediationRoute } from '@/app/api/projects/[projectId]/analytics/remediation/route';
import { startAnalysis } from '@/modules/analysis/service';
import { createProject } from '@/modules/projects/service';
import { analysisConfig } from '@/server/analysis/config';
import { processNextJob } from '@/server/analysis/worker';
import { setGitHubSourceForTests } from '@/server/github/source';
import { FakeGitHubSource, repositoryArchive } from './analysis-fixtures';
import { ORIGIN, signUp } from './helpers';

/* The analytics API through its route handlers, with real sessions: authentication, organization isolation, input. */

function request(path: string, cookie?: string): Request {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  current = headers;
  return new Request(`${ORIGIN}${path}`, { headers });
}

const read = async (response: Response) => ({ status: response.status, body: (await response.json()) as Record<string, unknown>, cache: response.headers.get('cache-control') });

const SOURCE = `// TODO: split\nexport function route(value: number) {\n  let total = value;\n${Array.from({ length: 17 }, () => '  if (total > value) { total += value; }').join('\n')}\n  return total;\n}\n`;

const ROUTES = { overview: overviewRoute, health: healthRoute, issues: issuesRoute, lifecycle: lifecycleRoute, complexity: complexityRoute, languages: languagesRoute, hotspots: hotspotsRoute, remediation: remediationRoute, insights: insightsRoute };

/** Every analytics endpoint of a project, for one session. */
function reads(projectId: string, cookie?: string, query = '') {
  const params = { params: Promise.resolve({ projectId }) };
  const base = `/api/projects/${projectId}/analytics`;
  return [
    ...Object.entries(ROUTES).map(([name, route]) => () => route(request(`${base}/${name}${query}`, cookie), params)),
    () => fileRoute(request(`${base}/file${query ? `${query}&` : '?'}path=src/app.ts`, cookie), params),
  ];
}

async function setup() {
  const owner = await signUp('Ada', 'ada@example.com');
  const project = await createProject(owner.tenant, { name: 'Alpha', repositoryUrl: 'https://github.com/acme/alpha' });
  const source = new FakeGitHubSource();
  source.archive = repositoryArchive([{ path: 'src/app.ts', content: SOURCE }]);
  source.files = { 'src/app.ts': SOURCE };
  setGitHubSourceForTests(source);
  for (let run = 0; run < 2; run += 1) {
    await startAnalysis(owner.tenant, project.id);
    await processNextJob('test-worker', { ...analysisConfig(), heartbeatMs: 25 });
  }
  return { owner, project };
}

beforeEach(() => {
  current = new Headers();
});

describe('analytics API', () => {
  it('requires a session on every endpoint', async () => {
    const { project } = await setup();
    for (const call of reads(project.id)) expect(await read(await call())).toMatchObject({ status: 401, body: { error: 'UNAUTHENTICATED' } });
  });

  it('serves every endpoint to a member, uncached', async () => {
    const { owner, project } = await setup();
    const responses = await Promise.all(reads(project.id, owner.cookie, '?range=all').map(async (call) => read(await call())));
    for (const response of responses) expect(response).toMatchObject({ status: 200, cache: 'no-store' });
    const [overview, health] = responses;
    expect(overview?.body).toMatchObject({ totalAnalyses: 2 });
    expect((health?.body.points as unknown[]).length).toBe(2);
  });

  it('answers not found for a project of another organization', async () => {
    const { project } = await setup();
    const stranger = await signUp('Eve', 'eve@example.com');
    for (const call of reads(project.id, stranger.cookie)) expect(await read(await call())).toMatchObject({ status: 404, body: { error: 'NOT_FOUND' } });
  });

  it('rejects invalid input instead of ignoring it', async () => {
    const { owner, project } = await setup();
    const params = { params: Promise.resolve({ projectId: project.id }) };
    const base = `/api/projects/${project.id}/analytics`;
    for (const query of ['?range=forever', '?range=custom', '?range=custom&from=2026-02-10&to=2026-02-01', '?severity=URGENT', '?tz=Mars/Olympus', '?status=RUNNING']) {
      expect(await read(await healthRoute(request(`${base}/health${query}`, owner.cookie), params)), query).toMatchObject({ status: 400 });
    }
    expect(await read(await fileRoute(request(`${base}/file`, owner.cookie), params))).toMatchObject({ status: 400 });
  });
});
