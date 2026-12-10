import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TenantContext } from '@/server/authz/context';

// The route handlers read the session through next/headers, which only exists inside a request.
// The session lookup is replaced; everything behind it (state check, service, database) is real.
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string }; organization: { id: string }; tenant: unknown } }));
vi.mock('@/server/auth/session', () => ({
  getSession: async () => (session.current ? { user: session.current.user } : null),
  getAppContext: async () => session.current,
}));

import { GET as callback } from '@/app/api/integrations/github/callback/route';
import { POST as webhook } from '@/app/api/webhooks/github/route';
import { startGitHubConnect } from '@/modules/github/service';
import { admin as db } from './admin-db';
import { setGitHubApiForTests } from '@/server/github/client';
import { GITHUB_STATE_COOKIE } from '@/server/github/state';
import { installation, MockGitHub } from './github-mock';
import { addMember, signUp } from './helpers';

const signIn = (account: { user: { id: string }; organization: { id: string }; tenant: TenantContext }) => {
  session.current = { user: { id: account.user.id }, organization: { id: account.organization.id }, tenant: account.tenant };
};

function begin(tenant: TenantContext) {
  const { url, stateCookie } = startGitHubConnect(tenant);
  return { state: new URL(url).searchParams.get('state')!, stateCookie };
}

function call(query: Record<string, string>, stateCookie?: string) {
  const url = new URL('http://localhost:3100/api/integrations/github/callback');
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return callback(new NextRequest(url, { headers: stateCookie ? { cookie: `${GITHUB_STATE_COOKIE}=${stateCookie}` } : {} }));
}

const outcome = (response: Response) => new URL(response.headers.get('location')!).searchParams.get('github');

describe('GitHub callback route', () => {
  let github: MockGitHub;

  beforeEach(() => {
    session.current = null;
    github = new MockGitHub();
    github.userInstallations.set('good-code', [installation('501')]);
    setGitHubApiForTests(github);
  });

  it('connects the installation, returns to the integrations page and clears the state cookie', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    signIn(ada);
    const { state, stateCookie } = begin(ada.tenant);

    const response = await call({ state, installation_id: '501', code: 'good-code', setup_action: 'install' }, stateCookie);

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('http://localhost:3100/settings/integrations?github=connected');
    expect(response.headers.get('set-cookie')).toMatch(new RegExp(`^${GITHUB_STATE_COOKIE.replace('.', '\\.')}=;.*Max-Age=0`));
    expect(await db.gitHubConnection.findMany({ select: { installationId: true, organizationId: true } })).toEqual([{ installationId: '501', organizationId: ada.organization.id }]);
    // Tokens and codes never appear in the redirect.
    expect(response.headers.get('location')).not.toMatch(/code|ghu_|ghs_/);
  });

  it('rejects a callback without the state cookie, with a wrong state or with a tampered cookie', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    signIn(ada);
    const { state, stateCookie } = begin(ada.tenant);
    const good = { installation_id: '501', code: 'good-code' };

    expect(outcome(await call({ ...good, state }))).toBe('state');
    expect(outcome(await call({ ...good, state: 'attacker-chosen' }, stateCookie))).toBe('state');
    expect(outcome(await call({ ...good }, stateCookie))).toBe('state');
    expect(outcome(await call({ ...good, state }, `${stateCookie}x`))).toBe('state');

    expect(github.calls).toEqual([]);
    expect(await db.gitHubConnection.count()).toBe(0);
  });

  it('rejects a state that was issued to another user or for another organization (login CSRF)', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const mallory = await signUp('Mallory', 'mallory@example.com');
    // Mallory starts the flow and tricks Ada's browser into finishing it with Mallory's cookie and code.
    const attack = begin(mallory.tenant);
    github.userInstallations.set('mallory-code', [installation('666', { accountLogin: 'mallory' })]);
    signIn(ada);

    expect(outcome(await call({ state: attack.state, installation_id: '666', code: 'mallory-code' }, attack.stateCookie))).toBe('state');
    expect(await db.gitHubConnection.count()).toBe(0);
  });

  it('rejects malformed callbacks and reports a cancelled or pending installation', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    signIn(ada);
    const { state, stateCookie } = begin(ada.tenant);

    expect(outcome(await call({ state, installation_id: '501' }, stateCookie))).toBe('invalid');
    expect(outcome(await call({ state, code: 'good-code' }, stateCookie))).toBe('invalid');
    expect(outcome(await call({ state, installation_id: '501; DROP TABLE', code: 'good-code' }, stateCookie))).toBe('invalid');
    expect(outcome(await call({ state, error: 'access_denied' }, stateCookie))).toBe('cancelled');
    expect(outcome(await call({ state, setup_action: 'request' }, stateCookie))).toBe('requested');
    expect(await db.gitHubConnection.count()).toBe(0);
  });

  it('reports an installation the GitHub user cannot access, and one owned by another organization', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    signIn(ada);
    let flow = begin(ada.tenant);
    expect(outcome(await call({ state: flow.state, installation_id: '999', code: 'good-code' }, flow.stateCookie))).toBe('forbidden');

    flow = begin(ada.tenant);
    expect(outcome(await call({ state: flow.state, installation_id: '501', code: 'good-code' }, flow.stateCookie))).toBe('connected');

    signIn(bob);
    flow = begin(bob.tenant);
    expect(outcome(await call({ state: flow.state, installation_id: '501', code: 'good-code' }, flow.stateCookie))).toBe('conflict');
    expect(await db.gitHubConnection.count()).toBe(1);
  });

  it('checks the role again at the callback', async () => {
    const owner = await signUp('Ada', 'ada@example.com');
    const bob = await signUp('Bob', 'bob@example.com');
    const flow = begin(owner.tenant);
    // Bob is demoted to a plain member of Ada's organization and replays her flow as himself.
    const member = (await addMember(owner.organization.id, bob.user.id, 'MEMBER')).tenant;
    signIn({ user: bob.user, organization: owner.organization, tenant: member });
    expect(outcome(await call({ state: flow.state, installation_id: '501', code: 'good-code' }, flow.stateCookie))).toBe('state');

    // Even with a state of his own (which a member cannot obtain through the app), the service refuses.
    const { createConnectState } = await import('@/server/github/state');
    const forged = createConnectState(bob.user.id, owner.organization.id);
    expect(outcome(await call({ state: forged.state, installation_id: '501', code: 'good-code' }, forged.cookie))).toBe('forbidden');
    expect(await db.gitHubConnection.count()).toBe(0);
  });

  it('sends a signed-out visitor to sign in without touching GitHub', async () => {
    const response = await call({ state: 'x', installation_id: '501', code: 'good-code' });
    expect(response.headers.get('location')).toBe('http://localhost:3100/sign-in?next=%2Fsettings%2Fintegrations');
    expect(github.calls).toEqual([]);
  });
});

describe('GitHub webhook route', () => {
  const post = (body: string, headers: Record<string, string>) => webhook(new Request('http://localhost:3100/api/webhooks/github', { method: 'POST', body, headers }));
  const signature = (body: string, secret = 'test-webhook-secret') => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

  it('rejects unsigned and wrongly signed deliveries before doing anything', async () => {
    const body = JSON.stringify({ action: 'deleted', installation: { id: 501 } });
    const headers = { 'x-github-event': 'installation', 'x-github-delivery': 'r-1' };

    expect((await post(body, headers)).status).toBe(401);
    expect((await post(body, { ...headers, 'x-hub-signature-256': signature(body, 'wrong-secret') })).status).toBe(401);
    expect((await post(`${body}\n`, { ...headers, 'x-hub-signature-256': signature(body) })).status).toBe(401);
    expect(await db.webhookDelivery.count()).toBe(0);
  });

  it('applies a signed delivery once and acknowledges the redelivery', async () => {
    const ada = await signUp('Ada', 'ada@example.com');
    const github = new MockGitHub();
    github.userInstallations.set('good-code', [installation('501')]);
    setGitHubApiForTests(github);
    const { completeGitHubConnect } = await import('@/modules/github/service');
    await completeGitHubConnect(ada.tenant, { installationId: '501', code: 'good-code' });

    const body = JSON.stringify({ action: 'deleted', installation: { id: 501 } });
    const headers = { 'x-github-event': 'installation', 'x-github-delivery': 'r-2', 'x-hub-signature-256': signature(body) };

    const first = await post(body, headers);
    expect([first.status, await first.json()]).toEqual([200, { ok: true, outcome: 'processed' }]);
    expect((await db.gitHubConnection.findFirstOrThrow()).status).toBe('REVOKED');

    const again = await post(body, headers);
    expect(await again.json()).toEqual({ ok: true, outcome: 'duplicate' });
    expect(await db.webhookDelivery.count()).toBe(1);
  });

  it('rejects signed requests without delivery headers or with invalid JSON', async () => {
    const body = JSON.stringify({ zen: 'ok' });
    expect((await post(body, { 'x-hub-signature-256': signature(body) })).status).toBe(400);
    expect((await post('{not json', { 'x-github-event': 'ping', 'x-github-delivery': 'r-3', 'x-hub-signature-256': signature('{not json') })).status).toBe(400);
  });
});
