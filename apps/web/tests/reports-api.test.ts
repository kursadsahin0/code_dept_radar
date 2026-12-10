import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let current = new Headers();
vi.mock('next/headers', () => ({ headers: async () => current, cookies: async () => ({ get: () => undefined, getAll: () => [] }) }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
/** `after()` callbacks of the route handlers: run by the test when it wants the report generated. */
const scheduled: (() => Promise<void> | void)[] = [];
let storageConfigured = true;
vi.mock('@/server/reports/config', async (original) => {
  const actual = await original<typeof import('@/server/reports/config')>();
  return { ...actual, storageStatus: () => (storageConfigured ? actual.storageStatus() : { ready: false, reason: 'NOT_CONFIGURED_FOR_PRODUCTION' }) };
});
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: (task: () => Promise<void> | void) => void scheduled.push(task) }));

import { GET as listRoute, POST as createRoute } from '@/app/api/projects/[projectId]/reports/route';
import { POST as previewRoute } from '@/app/api/projects/[projectId]/reports/preview/route';
import { GET as downloadRoute } from '@/app/api/reports/[reportId]/download/route';
import { POST as retryRoute } from '@/app/api/reports/[reportId]/retry/route';
import { DELETE as deleteRoute, GET as detailRoute } from '@/app/api/reports/[reportId]/route';
import { startAnalysis } from '@/modules/analysis/service';
import { createProject } from '@/modules/projects/service';
import { analysisConfig } from '@/server/analysis/config';
import { processNextJob } from '@/server/analysis/worker';
import { admin as db } from './admin-db';
import { setGitHubSourceForTests } from '@/server/github/source';
import { MemoryReportStorage, setReportStorageForTests } from '@/server/reports/storage';
import { FakeGitHubSource, repositoryArchive } from './analysis-fixtures';
import { ORIGIN, signUp } from './helpers';

/* The reports API through its route handlers, with real sessions: authentication, origin, isolation, download. */

type Call = { cookie?: string | undefined; method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; origin?: string | null };

function request(path: string, call: Call = {}): Request {
  const headers = new Headers();
  const method = call.method ?? 'GET';
  if (call.cookie) headers.set('cookie', call.cookie);
  if (method !== 'GET') {
    if (call.origin !== null) headers.set('origin', call.origin ?? ORIGIN);
    headers.set('content-type', 'application/json');
  }
  current = headers;
  return new Request(`${ORIGIN}${path}`, { method, headers, body: method === 'POST' ? JSON.stringify(call.body ?? {}) : null });
}

const read = async (response: Response) => ({ status: response.status, body: (await response.json()) as Record<string, unknown> });
const project = (projectId: string) => ({ params: Promise.resolve({ projectId }) });
const report = (reportId: string) => ({ params: Promise.resolve({ reportId }) });

let storage: MemoryReportStorage;
beforeEach(() => {
  current = new Headers();
  scheduled.length = 0;
  storage = new MemoryReportStorage();
  setReportStorageForTests(storage);
});
afterEach(() => setReportStorageForTests(null));

async function setup() {
  const owner = await signUp('Ada', 'ada@example.com');
  const created = await createProject(owner.tenant, { name: 'Alpha', repositoryUrl: 'https://github.com/acme/alpha' });
  const source = new FakeGitHubSource();
  source.archive = repositoryArchive([{ path: 'src/app.ts', content: '// TODO: split\nexport const a = 1;\n' }]);
  setGitHubSourceForTests(source);
  await startAnalysis(owner.tenant, created.id);
  await processNextJob('test-worker', { ...analysisConfig(), heartbeatMs: 25 });
  return { owner, projectId: created.id };
}

/** Creates a report through the API and runs the generation the route scheduled. */
async function createAndRun(projectId: string, cookie: string, body: Record<string, unknown> = { type: 'ANALYSIS', format: 'CSV', title: 'Rapor' }) {
  const created = await read(await createRoute(request(`/api/projects/${projectId}/reports`, { cookie, method: 'POST', body }), project(projectId)));
  expect(created.status).toBe(200);
  for (const task of scheduled.splice(0)) await task();
  return String(created.body.id);
}

describe('reports API', () => {
  it('requires a session on every endpoint', async () => {
    const { owner, projectId } = await setup();
    const id = await createAndRun(projectId, owner.cookie);
    const calls = [
      () => listRoute(request(`/api/projects/${projectId}/reports`), project(projectId)),
      () => createRoute(request(`/api/projects/${projectId}/reports`, { method: 'POST', body: { type: 'ANALYSIS', format: 'PDF', title: 'x' } }), project(projectId)),
      () => previewRoute(request(`/api/projects/${projectId}/reports/preview`, { method: 'POST', body: { type: 'ANALYSIS', format: 'PDF', title: 'x' } }), project(projectId)),
      () => detailRoute(request(`/api/reports/${id}`), report(id)),
      () => retryRoute(request(`/api/reports/${id}/retry`, { method: 'POST' }), report(id)),
      () => deleteRoute(request(`/api/reports/${id}`, { method: 'DELETE' }), report(id)),
      () => downloadRoute(request(`/api/reports/${id}/download`), report(id)),
    ];
    for (const call of calls) expect(await read(await call())).toMatchObject({ status: 401, body: { error: 'UNAUTHENTICATED' } });
    expect(await db.report.count()).toBe(1);
  });

  it('generates a report after answering and streams it to members only', async () => {
    const { owner, projectId } = await setup();
    const id = await createAndRun(projectId, owner.cookie);
    expect(await read(await detailRoute(request(`/api/reports/${id}`, { cookie: owner.cookie }), report(id)))).toMatchObject({ status: 200, body: { status: 'COMPLETED', downloadable: true } });
    const response = await downloadRoute(request(`/api/reports/${id}/download`, { cookie: owner.cookie }), report(id));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toMatch(/^attachment; filename="rapor-\d{4}-\d{2}-\d{2}\.csv"/);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    // The byte order mark is kept for Excel (Response.text() would strip it, so read the bytes).
    const bytes = Buffer.from(await response.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.subarray(3).toString('utf8').startsWith('section,metric,value')).toBe(true);
    // The storage key is never part of an answer.
    const detail = JSON.stringify((await read(await detailRoute(request(`/api/reports/${id}`, { cookie: owner.cookie }), report(id)))).body);
    expect(detail).not.toContain('storageKey');
    expect(detail).not.toMatch(/[a-z0-9]+\/[a-z0-9]+\/[a-z0-9]+\.csv/);
    expect(detail).toContain('"fileName":"rapor-');
  });

  it('hides reports and projects of other organizations', async () => {
    const { owner, projectId } = await setup();
    const id = await createAndRun(projectId, owner.cookie);
    const stranger = await signUp('Eve', 'eve@example.com');
    const calls = [
      () => listRoute(request(`/api/projects/${projectId}/reports`, { cookie: stranger.cookie }), project(projectId)),
      () => createRoute(request(`/api/projects/${projectId}/reports`, { cookie: stranger.cookie, method: 'POST', body: { type: 'ANALYSIS', format: 'PDF', title: 'x' } }), project(projectId)),
      () => detailRoute(request(`/api/reports/${id}`, { cookie: stranger.cookie }), report(id)),
      () => retryRoute(request(`/api/reports/${id}/retry`, { cookie: stranger.cookie, method: 'POST' }), report(id)),
      () => deleteRoute(request(`/api/reports/${id}`, { cookie: stranger.cookie, method: 'DELETE' }), report(id)),
      () => downloadRoute(request(`/api/reports/${id}/download`, { cookie: stranger.cookie }), report(id)),
    ];
    for (const call of calls) expect(await read(await call())).toMatchObject({ status: 404, body: { error: 'NOT_FOUND' } });
    expect(storage.files.size).toBe(1);
  });

  it('refuses state changes from other origins', async () => {
    const { owner, projectId } = await setup();
    const id = await createAndRun(projectId, owner.cookie);
    for (const origin of [null, 'https://evil.example']) {
      expect((await createRoute(request(`/api/projects/${projectId}/reports`, { cookie: owner.cookie, method: 'POST', origin, body: { type: 'ANALYSIS', format: 'PDF', title: 'x' } }), project(projectId))).status).toBe(403);
      expect((await deleteRoute(request(`/api/reports/${id}`, { cookie: owner.cookie, method: 'DELETE', origin }), report(id))).status).toBe(403);
    }
    expect(await db.report.count()).toBe(1);
  });

  it('validates the request body', async () => {
    const { owner, projectId } = await setup();
    const response = await read(await createRoute(request(`/api/projects/${projectId}/reports`, { cookie: owner.cookie, method: 'POST', body: { type: 'EXECUTIVE_SUMMARY', format: 'CSV', title: '' } }), project(projectId)));
    expect(response).toMatchObject({ status: 400, body: { error: 'INVALID' } });
    expect(Object.keys(response.body.fieldErrors as object)).toEqual(expect.arrayContaining(['title', 'format']));
  });

  it('answers 409 before completion, 410 after expiry and 404 after deletion', async () => {
    const { owner, projectId } = await setup();
    const created = await read(await createRoute(request(`/api/projects/${projectId}/reports`, { cookie: owner.cookie, method: 'POST', body: { type: 'ANALYSIS', format: 'PDF', title: 'x' } }), project(projectId)));
    const id = String(created.body.id);
    expect((await downloadRoute(request(`/api/reports/${id}/download`, { cookie: owner.cookie }), report(id))).status).toBe(409);
    for (const task of scheduled.splice(0)) await task();
    expect((await downloadRoute(request(`/api/reports/${id}/download`, { cookie: owner.cookie }), report(id))).status).toBe(200);
    await db.report.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await read(await downloadRoute(request(`/api/reports/${id}/download`, { cookie: owner.cookie }), report(id)))).toMatchObject({ status: 410, body: { error: 'EXPIRED' } });
    expect(await read(await deleteRoute(request(`/api/reports/${id}`, { cookie: owner.cookie, method: 'DELETE' }), report(id)))).toMatchObject({ status: 200 });
    expect((await downloadRoute(request(`/api/reports/${id}/download`, { cookie: owner.cookie }), report(id))).status).toBe(404);
  });

  it('reports unconfigured storage instead of accepting the request', async () => {
    const { owner, projectId } = await setup();
    storageConfigured = false;
    try {
      const response = await read(await createRoute(request(`/api/projects/${projectId}/reports`, { cookie: owner.cookie, method: 'POST', body: { type: 'ANALYSIS', format: 'PDF', title: 'x' } }), project(projectId)));
      expect(response).toMatchObject({ status: 503, body: { error: 'UNAVAILABLE' } });
    } finally {
      storageConfigured = true;
    }
    expect(await db.report.count()).toBe(0);
  });
});
